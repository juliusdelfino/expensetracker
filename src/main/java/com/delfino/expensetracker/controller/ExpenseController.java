package com.delfino.expensetracker.controller;

import com.delfino.expensetracker.dto.expense.ExpenseExportDto;
import com.delfino.expensetracker.service.CountryService;
import com.delfino.expensetracker.dto.auth.UserToken;
import com.delfino.expensetracker.dto.common.ErrorResponse;
import com.delfino.expensetracker.dto.common.MessageResponse;
import com.delfino.expensetracker.dto.expense.AttachmentPathResponse;
import com.delfino.expensetracker.dto.expense.EnrichedExpense;
import com.delfino.expensetracker.dto.expense.ExpenseDetailResponse;
import com.delfino.expensetracker.dto.expense.ExpenseItemRequest;
import com.delfino.expensetracker.dto.expense.ExpenseReportLinkResponse;
import com.delfino.expensetracker.dto.expense.ExpenseRequest;
import com.delfino.expensetracker.dto.expense.MatchingItem;
import com.delfino.expensetracker.dto.expense.SimilarExpenseResponse;
import com.delfino.expensetracker.dto.expense.StoreRequest;
import com.delfino.expensetracker.model.Expense;
import com.delfino.expensetracker.model.ExpenseItem;
import com.delfino.expensetracker.model.ExpenseType;
import com.delfino.expensetracker.model.Store;
import com.delfino.expensetracker.repository.ExpenseItemRepository;
import com.delfino.expensetracker.repository.ExpenseRepository;
import com.delfino.expensetracker.repository.ReportRepository;
import com.delfino.expensetracker.repository.StoreRepository;
import com.delfino.expensetracker.service.ExpenseService;
import com.delfino.expensetracker.service.SupportedCurrencyService;
import com.delfino.expensetracker.util.ReceiptStorageUtils;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.StringUtils;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.*;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Stream;

@RestController
@RequestMapping("/api/expenses")
@Validated
public class ExpenseController {

    private final ExpenseService expenseService;
    private final ExpenseRepository expenseRepository;
    private final ExpenseItemRepository expenseItemRepository;
    private final StoreRepository storeRepository;
    private final ReportRepository reportRepository;
    private final SupportedCurrencyService supportedCurrencyService;
    private final CountryService countryService;

    @Value("${app.data.dir:data}")
    private String dataDir;

    @Value("${ocr.batch.max-files:20}")
    private int batchMaxFiles;

    @Value("${ocr.batch.queue-enabled:true}")
    private boolean batchQueueEnabled;

    public ExpenseController(ExpenseService expenseService, ExpenseRepository expenseRepository,
                             ExpenseItemRepository expenseItemRepository, StoreRepository storeRepository,
                             ReportRepository reportRepository,
                             SupportedCurrencyService supportedCurrencyService, CountryService countryService) {
        this.expenseService = expenseService;
        this.expenseRepository = expenseRepository;
        this.expenseItemRepository = expenseItemRepository;
        this.storeRepository = storeRepository;
        this.reportRepository = reportRepository;
        this.supportedCurrencyService = supportedCurrencyService;
        this.countryService = countryService;
    }

    @GetMapping
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> list(@RequestParam(required = false) @Size(max = 100) String search,
                                  @RequestParam(required = false, defaultValue = "false") boolean includeDeleted,
                                  @RequestParam(required = false) String startDate,
                                  @RequestParam(required = false) String endDate,
                                  @RequestParam(required = false) String createdDateFrom,
                                  @RequestParam(required = false) String createdDateTo,
                                  @RequestParam(required = false) List<String> category,
                                  @RequestParam(required = false) List<String> country,
                                  @RequestParam(required = false) List<String> storeName,
                                  UserToken userToken) {
        long userId = userToken.getUserId();
        if (search != null) search = search.trim();
        List<Expense> expenses = expenseService.search(userId, search, includeDeleted);

        expenses = filterByDateRange(expenses, startDate, endDate);
        expenses = filterByCreatedDateRange(expenses, createdDateFrom, createdDateTo);

        // Apply category filter (OR within categories)
        List<String> categories = nonBlank(category);
        if (!categories.isEmpty()) {
            expenses = expenses.stream()
                    .filter(e -> categories.stream().anyMatch(c -> c.equalsIgnoreCase(e.getCategory())))
                    .toList();
        }
        // Batch-load this user's stores in one query (avoids N+1 across filter + enrichment)
        Map<Long, Store> storeMap = expenseService.getStoreMapForUser(userId);

        // Apply country filter (OR within countries)
        List<String> countries = nonBlank(country);
        if (!countries.isEmpty()) {
            expenses = filterByCountry(expenses, countries, storeMap);
        }

        // Apply store-name filter
        List<String> storeNames = nonBlank(storeName);
        if (!storeNames.isEmpty()) {
            expenses = expenses.stream()
                    .filter(e -> {
                        if (e.getStoreId() == null) return false;
                        Store s = storeMap.get(e.getStoreId());
                        if (s == null || s.getName() == null) return false;
                        String sn = s.getName().toLowerCase();
                        return storeNames.stream().anyMatch(n -> sn.contains(n.toLowerCase()));
                    }).toList();
        }

        // Sort by date descending
        expenses = new ArrayList<>(expenses);
        expenses.sort((a, b) -> {
            if (a.getTransactionDatetime() == null && b.getTransactionDatetime() == null) return 0;
            if (a.getTransactionDatetime() == null) return 1;
            if (b.getTransactionDatetime() == null) return -1;
            return b.getTransactionDatetime().compareTo(a.getTransactionDatetime());
        });

        List<EnrichedExpense> enriched = enrichExpenses(expenses, search, storeMap);
        return ResponseEntity.ok(enriched);
    }

    @GetMapping("/categories")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> categories(UserToken userToken) {
        long userId = userToken.getUserId();
        List<String> cats = expenseRepository.findByUserIdAndDeletedFalse(userId).stream()
                .map(Expense::getCategory)
                .filter(Objects::nonNull)
                .filter(c -> !c.isBlank())
                .distinct()
                .sorted()
                .toList();
        return ResponseEntity.ok(cats);
    }

    @GetMapping("/{expenseUrlId}")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> get(@PathVariable String expenseUrlId, UserToken userToken) {
        Long userId = userToken != null ? userToken.getUserId() : null;
        return expenseRepository.findByUrlId(expenseUrlId)
                .map(expense -> {
                    boolean isOwner = userId != null && expense.getUserId() == userId;
                    if (!isOwner) {
                        return ResponseEntity.status(403).body((Object) new ErrorResponse("Access denied"));
                    }
                    return ResponseEntity.ok((Object) new ExpenseDetailResponse(
                            expense,
                            expenseItemRepository.findByExpenseId(expense.getId()),
                            expense.getStoreId() != null ? storeRepository.findById(expense.getStoreId()).orElse(null) : null,
                            isOwner
                    ));
                })
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/{expenseUrlId}/reports")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> expenseReports(@PathVariable String expenseUrlId, UserToken userToken) {
        long userId = userToken.getUserId();
        Expense expense = expenseRepository.findByUrlId(expenseUrlId).orElse(null);
        if (expense == null || expense.getUserId() != userId) {
            return ResponseEntity.status(404).body(new ErrorResponse("Expense not found"));
        }

        List<ExpenseReportLinkResponse> reports = reportRepository.findByUserIdOrderByCreatedAtDesc(userId).stream()
                .filter(r -> r.getExpenseIds() != null && r.getExpenseIds().contains(expense.getId()))
                .map(r -> new ExpenseReportLinkResponse(
                        r.getId(),
                        r.getTitle(),
                        r.getGroupBy() != null ? r.getGroupBy().name() : null,
                        r.getCreatedAt(),
                        r.getExpenseIds() != null ? r.getExpenseIds().size() : 0
                ))
                .toList();
        return ResponseEntity.ok(reports);
    }

    @GetMapping("/{expenseUrlId}/similar")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> similarExpenses(@PathVariable String expenseUrlId,
                                             @RequestParam(defaultValue = "12") int limit,
                                             UserToken userToken) {
        long userId = userToken.getUserId();
        Expense expense = expenseRepository.findByUrlId(expenseUrlId).orElse(null);
        if (expense == null || expense.getUserId() != userId) {
            return ResponseEntity.status(404).body(new ErrorResponse("Expense not found"));
        }

        int safeLimit = Math.clamp(limit, 1, 30);
        Map<Long, Store> storeMap = expenseService.getStoreMapForUser(userId);
        Store currentStore = expense.getStoreId() != null ? storeMap.get(expense.getStoreId()) : null;
        String currentStoreName = normalizeStoreName(currentStore != null ? currentStore.getName() : null);
        String currentStoreAddress = normalizeStoreAddress(currentStore);

        List<SimilarExpenseResponse> similar = expenseRepository.findByUserIdAndDeletedFalse(userId).stream()
                .filter(e -> e.getId() != expense.getId())
                .filter(e -> matchesSimilarExpense(e, expense, currentStoreName, currentStoreAddress, storeMap))
                .sorted((a, b) -> {
                    if (a.getTransactionDatetime() == null && b.getTransactionDatetime() == null) return 0;
                    if (a.getTransactionDatetime() == null) return 1;
                    if (b.getTransactionDatetime() == null) return -1;
                    return b.getTransactionDatetime().compareTo(a.getTransactionDatetime());
                })
                .limit(safeLimit)
                .map(e -> {
                    Store s = e.getStoreId() != null ? storeMap.get(e.getStoreId()) : null;
                    return new SimilarExpenseResponse(
                            e.getUrlId(),
                            e.getImagePath(),
                            s != null ? s.getName() : null,
                            s != null ? s.getWebsite() : null,
                            formatStoreAddress(s),
                            e.getCategory(),
                            e.getAmount(),
                            e.getCurrency(),
                            e.getTransactionDatetime());
                })
                .toList();
        return ResponseEntity.ok(similar);
    }

    @PostMapping("/manual")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> createManual(@RequestBody @Valid ExpenseRequest request, UserToken userToken) {
        long userId = userToken.getUserId();
        if (!supportedCurrencyService.isSupported(request.getCurrency())) {
            return ResponseEntity.badRequest().body(new ErrorResponse("Unsupported currency: " + request.getCurrency()));
        }
        request.setCurrency(request.getCurrency().toUpperCase());
        Expense expense = toExpense(request);
        Expense saved = expenseService.createManualExpense(expense, userId);
        return ResponseEntity.ok(saved);
    }

    @PostMapping("/manual/import")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> createImportedManual(@RequestBody @Valid ExpenseRequest request, UserToken userToken) {
        long userId = userToken.getUserId();
        if (!expenseService.canCreateDataImport(userId)) {
            return ResponseEntity.badRequest().body(new ErrorResponse("Daily data import limit reached (50 expenses). Please try again tomorrow."));
        }
        if (!supportedCurrencyService.isSupported(request.getCurrency())) {
            return ResponseEntity.badRequest().body(new ErrorResponse("Unsupported currency: " + request.getCurrency()));
        }
        request.setCurrency(request.getCurrency().toUpperCase());
        Expense expense = toExpense(request);
        expense.setType(ExpenseType.DATA_IMPORT);
        try {
            Expense saved = expenseService.createManualExpense(expense, userId);
            return ResponseEntity.ok(saved);
        } catch (IllegalArgumentException e) {
            if (e.getMessage() != null && e.getMessage().contains("Daily data import limit reached")) {
                return ResponseEntity.badRequest().body(new ErrorResponse(e.getMessage()));
            }
            throw e;
        }
    }

    @PostMapping("/scan")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> uploadReceipt(@RequestParam("file") MultipartFile file, UserToken userToken) throws IOException {
        long userId = userToken.getUserId();
        Path filePath = storeReceiptFile(userId, file);
        Expense expense = expenseService.createReceiptScanExpense(userId,
                ReceiptStorageUtils.relativizeToDataDir(dataDir, filePath));
        return ResponseEntity.ok(expense);
    }

    @PostMapping("/scan/batch")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> uploadReceiptBatch(@RequestParam("files") List<MultipartFile> files, UserToken userToken) throws IOException {
        long userId = userToken.getUserId();
        if (files.isEmpty()) {
            return ResponseEntity.badRequest().body(new ErrorResponse("At least one file is required"));
        }
        if (files.size() > batchMaxFiles) {
            return ResponseEntity.badRequest().body(new ErrorResponse("Maximum " + batchMaxFiles + " files allowed per batch"));
        }
        List<String> imagePaths = new ArrayList<>();
        for (MultipartFile file : files) {

            Path filePath = storeReceiptFile(userId, file);
            String storedPath = ReceiptStorageUtils.relativizeToDataDir(dataDir, filePath);
            Files.write(filePath, file.getBytes());
            imagePaths.add(storedPath);
        }
        List<Expense> expenses = expenseService.createReceiptScanExpensesBatch(userId, imagePaths, batchQueueEnabled);
        return ResponseEntity.ok(expenses);
    }

    static String buildReceiptStoragePath(long userId, String originalFilename) {
        return ReceiptStorageUtils.buildRelativePath(userId, LocalDate.now(), UUID.randomUUID(), originalFilename);
    }

    private Path storeReceiptFile(long userId, MultipartFile file) throws IOException {
        String relativePath = buildReceiptStoragePath(userId, file.getOriginalFilename());
        Path filePath = Path.of(dataDir).resolve(relativePath);
        Files.createDirectories(filePath.getParent());
        Files.write(filePath, file.getBytes(), StandardOpenOption.CREATE_NEW);
        return filePath;
    }

    @PutMapping("/{expenseUrlId}")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> update(@PathVariable String expenseUrlId, @RequestBody @Valid ExpenseRequest request,
                                    UserToken userToken) {
        long userId = userToken.getUserId();
        if (StringUtils.hasText(request.getCurrency())) {
            if (!supportedCurrencyService.isSupported(request.getCurrency())) {
                return ResponseEntity.badRequest().body(new ErrorResponse("Unsupported currency: " + request.getCurrency()));
            }
            request.setCurrency(request.getCurrency().toUpperCase());
        }
        Expense updated = expenseService.updateExpense(expenseUrlId, toExpense(request), userId);
        return ResponseEntity.ok(updated);
    }

    @DeleteMapping("/{expenseUrlId}")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<MessageResponse> delete(@PathVariable String expenseUrlId, UserToken userToken) {
        expenseService.softDelete(expenseUrlId, userToken.getUserId());
        return ResponseEntity.ok(new MessageResponse("Deleted"));
    }

    @PatchMapping("/{expenseUrlId}/restore")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<MessageResponse> restore(@PathVariable String expenseUrlId, UserToken userToken) {
        expenseService.restore(expenseUrlId, userToken.getUserId());
        return ResponseEntity.ok(new MessageResponse("Restored"));
    }

    @PostMapping("/{expenseUrlId}/retry")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<MessageResponse> retry(@PathVariable String expenseUrlId, UserToken userToken) {
        expenseService.retryOcr(expenseUrlId, userToken.getUserId());
        return ResponseEntity.ok(new MessageResponse("Retry initiated"));
    }

    @PostMapping("/{expenseUrlId}/duplicate")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> duplicate(@PathVariable String expenseUrlId, UserToken userToken) {
        Expense copy = expenseService.duplicate(expenseUrlId, userToken.getUserId());
        return ResponseEntity.ok(copy);
    }

    // --- Items ---
    @PostMapping("/{expenseUrlId}/items")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> addItem(@PathVariable String expenseUrlId, @RequestBody @Valid ExpenseItemRequest request) {
        ExpenseItem saved = expenseService.saveItem(expenseUrlId, toExpenseItem(request));
        return ResponseEntity.ok(saved);
    }

    @PutMapping("/{expenseUrlId}/items/{itemId}")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> updateItem(@PathVariable String expenseUrlId, @PathVariable Long itemId,
                                        @RequestBody @Valid ExpenseItemRequest request) {
        ExpenseItem item = toExpenseItem(request);
        item.setId(itemId);
        ExpenseItem saved = expenseService.saveItem(expenseUrlId, item);
        return ResponseEntity.ok(saved);
    }

    @DeleteMapping("/{expenseUrlId}/items/{itemId}")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<MessageResponse> deleteItem(@PathVariable String expenseUrlId, @PathVariable Long itemId,
                                                      UserToken userToken) {
        expenseService.softDeleteItem(expenseUrlId, itemId, userToken.getUserId());
        return ResponseEntity.ok(new MessageResponse("Item deleted"));
    }

    // --- Store ---
    @PutMapping("/{expenseUrlId}/store")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> updateStore(@PathVariable String expenseUrlId, @RequestBody @Valid StoreRequest request,
                                         UserToken userToken) {
        Store saved = expenseService.saveStore(expenseUrlId, toStore(request), userToken.getUserId());
        return ResponseEntity.ok(saved);
    }

    // --- Attachments ---
    @PostMapping("/{expenseUrlId}/attachments")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<AttachmentPathResponse> addAttachment(@PathVariable String expenseUrlId,
                                           @RequestParam("file") MultipartFile file, UserToken userToken) throws IOException {
        String path = expenseService.addAttachment(expenseUrlId, userToken.getUserId(), file.getOriginalFilename(), file.getBytes());
        return ResponseEntity.ok(new AttachmentPathResponse(path));
    }

    @DeleteMapping("/{expenseUrlId}/attachments/{filename}")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<MessageResponse> removeAttachment(@PathVariable String expenseUrlId,
                                              @PathVariable String filename, UserToken userToken) {
        expenseService.removeAttachment(expenseUrlId, userToken.getUserId(), filename);
        return ResponseEntity.ok(new MessageResponse("Attachment removed"));
    }

    @PostMapping("/{expenseUrlId}/receipt")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<MessageResponse> setManualReceipt(@PathVariable String expenseUrlId,
            @RequestParam("file") MultipartFile file, UserToken userToken) throws IOException {
        expenseService.setManualReceipt(expenseUrlId, userToken.getUserId(), file.getBytes());
        return ResponseEntity.ok(new MessageResponse("Receipt updated"));
    }

    @DeleteMapping("/{expenseUrlId}/receipt")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<MessageResponse> removeManualReceipt(@PathVariable String expenseUrlId, UserToken userToken) {
        expenseService.removeManualReceipt(expenseUrlId, userToken.getUserId());
        return ResponseEntity.ok(new MessageResponse("Receipt removed"));
    }

    // --- Export ---
    @GetMapping("/export")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> export(@RequestParam(defaultValue = "json") String format,
                                    @RequestParam(required = false) String search,
                                    @RequestParam(required = false, defaultValue = "false") boolean includeDeleted,
                                    @RequestParam(required = false) String startDate,
                                    @RequestParam(required = false) String endDate,
                                    @RequestParam(required = false) String createdDateFrom,
                                    @RequestParam(required = false) String createdDateTo,
                                    @RequestParam(required = false) List<String> category,
                                    @RequestParam(required = false) List<String> country,
                                    @RequestParam(required = false) List<String> storeName,
                                    UserToken userToken) {
        long userId = userToken.getUserId();
        if (search != null) search = search.trim();
        List<Expense> expenses = expenseService.search(userId, search, includeDeleted);

        expenses = filterByDateRange(expenses, startDate, endDate);
        expenses = filterByCreatedDateRange(expenses, createdDateFrom, createdDateTo);

        List<String> categories = nonBlank(category);
        if (!categories.isEmpty()) {
            expenses = expenses.stream()
                    .filter(e -> categories.stream().anyMatch(c -> c.equalsIgnoreCase(e.getCategory())))
                    .toList();
        }

        Map<Long, Store> storeMap = expenseService.getStoreMapForUser(userId);

        List<String> countries = nonBlank(country);
        if (!countries.isEmpty()) {
            expenses = filterByCountry(expenses, countries, storeMap);
        }

        List<String> storeNames = nonBlank(storeName);
        if (!storeNames.isEmpty()) {
            expenses = expenses.stream()
                    .filter(e -> {
                        if (e.getStoreId() == null) return false;
                        Store s = storeMap.get(e.getStoreId());
                        if (s == null || s.getName() == null) return false;
                        String sn = s.getName().toLowerCase();
                        return storeNames.stream().anyMatch(n -> sn.contains(n.toLowerCase()));
                    }).toList();
        }

        expenses = new ArrayList<>(expenses);
        expenses.sort((a, b) -> {
            if (a.getTransactionDatetime() == null && b.getTransactionDatetime() == null) return 0;
            if (a.getTransactionDatetime() == null) return 1;
            if (b.getTransactionDatetime() == null) return -1;
            return b.getTransactionDatetime().compareTo(a.getTransactionDatetime());
        });

        // Batch-load items for all expenses in one query
        Map<Long, List<ExpenseItem>> itemsByExpense = expenseService.getItemsByExpenseId(expenses);

        if ("csv".equalsIgnoreCase(format)) {
            StringBuilder csv = new StringBuilder();
            csv.append("ID,Date,Amount,Currency,AmountInBase,Category,StoreName,ReceiptNumber,Type,Status,Notes,Tags,Items\n");
            for (Expense e : expenses) {
                List<ExpenseItem> items = itemsByExpense.getOrDefault(e.getId(), List.of());
                String resolvedStoreName = "";
                if (e.getStoreId() != null) {
                    Store resolvedStore = storeMap.get(e.getStoreId());
                    if (resolvedStore != null && resolvedStore.getName() != null) {
                        resolvedStoreName = resolvedStore.getName();
                    }
                }
                String itemsSummary = items.isEmpty() ? "" :
                        items.stream()
                                .map(i -> escapeCsv(i.getItemName()) + "(" + i.getQuantity() + "×" + i.getUnitPrice() + ")")
                                .reduce((a, b) -> a + "|" + b)
                                .orElse("");
                csv.append(String.join(",",
                        e.getUrlId(),
                        e.getTransactionDatetime() != null ? e.getTransactionDatetime().format(DateTimeFormatter.ISO_LOCAL_DATE_TIME) : "",
                        e.getAmount() != null ? e.getAmount().toPlainString() : "",
                        e.getCurrency() != null ? e.getCurrency() : "",
                        e.getAmountInBase() != null ? e.getAmountInBase().toPlainString() : "",
                        escapeCsv(e.getCategory()),
                        escapeCsv(resolvedStoreName),
                        escapeCsv(e.getReceiptNumber()),
                        e.getType() != null ? e.getType().name() : "",
                        e.getStatus() != null ? e.getStatus().name() : "",
                        escapeCsv(e.getNotes()),
                        e.getTags() != null ? String.join(";", e.getTags()) : "",
                        escapeCsv(itemsSummary)
                )).append("\n");
            }
            return ResponseEntity.ok()
                    .header("Content-Type", "text/csv")
                    .header("Content-Disposition", "attachment; filename=expenses.csv")
                    .body(csv.toString());
        }
        // JSON: return safe DTOs (no internal IDs) with items embedded
        List<ExpenseExportDto> dtos = expenses.stream()
                .map(e -> ExpenseExportDto.fromWithItems(
                        e,
                        itemsByExpense.getOrDefault(e.getId(), List.of()),
                        e.getStoreId() != null && storeMap.get(e.getStoreId()) != null
                                ? storeMap.get(e.getStoreId()).getName()
                                : null))
                .toList();
        return ResponseEntity.ok(dtos);
    }

    // --- Private helpers ---

    /** Filter expenses by date range (shared pattern used across controllers). */
    static List<Expense> filterByDateRange(List<Expense> expenses, String startDate, String endDate) {
        if (startDate != null && !startDate.isBlank()) {
            LocalDate start = LocalDate.parse(startDate);
            expenses = expenses.stream()
                    .filter(e -> e.getTransactionDatetime() != null
                            && !e.getTransactionDatetime().toLocalDate().isBefore(start))
                    .toList();
        }
        if (endDate != null && !endDate.isBlank()) {
            LocalDate end = LocalDate.parse(endDate);
            expenses = expenses.stream()
                    .filter(e -> e.getTransactionDatetime() != null
                            && !e.getTransactionDatetime().toLocalDate().isAfter(end))
                    .toList();
        }
        return expenses;
    }

    /** Filter expenses by the date they were created/scanned (independent of transaction date). */
    static List<Expense> filterByCreatedDateRange(List<Expense> expenses, String createdFrom, String createdTo) {
        if (createdFrom != null && !createdFrom.isBlank()) {
            LocalDate from = LocalDate.parse(createdFrom);
            expenses = expenses.stream()
                    .filter(e -> e.getCreatedAt() != null
                            && !e.getCreatedAt().toLocalDate().isBefore(from))
                    .toList();
        }
        if (createdTo != null && !createdTo.isBlank()) {
            LocalDate to = LocalDate.parse(createdTo);
            expenses = expenses.stream()
                    .filter(e -> e.getCreatedAt() != null
                            && !e.getCreatedAt().toLocalDate().isAfter(to))
                    .toList();
        }
        return expenses;
    }

    /** Filter expenses by country (supports both code and name, OR-matched across multiple values). */
    List<Expense> filterByCountry(List<Expense> expenses, List<String> countries, Map<Long, Store> storeMap) {
        List<String> countryFilters = countries.stream().map(String::toLowerCase).toList();
        List<String> resolvedCodes = countries.stream()
                .map(countryService::findCodeByName)
                .toList();
        return expenses.stream()
                .filter(e -> {
                    if (e.getStoreId() == null) return false;
                    Store s = storeMap.get(e.getStoreId());
                    if (s == null) return false;
                    for (int i = 0; i < countryFilters.size(); i++) {
                        if (matchesCountry(s, countryFilters.get(i), resolvedCodes.get(i))) return true;
                    }
                    return false;
                })
                .toList();
    }

    /** Check if a store matches a country filter (shared logic). */
    private boolean matchesCountry(Store s, String countryFilterLower, String resolvedCode) {
        if (s.getCountry() == null) return false;
        String sc = s.getCountry().toLowerCase();
        if (sc.contains(countryFilterLower)) return true;
        if (sc.equalsIgnoreCase(resolvedCode)) return true;
        String name = countryService.getName(s.getCountry());
        return name != null && name.toLowerCase().contains(countryFilterLower);
    }

    /** Enrich expenses with store info and matching items for the list view. */
    private List<EnrichedExpense> enrichExpenses(List<Expense> expenses, String search, Map<Long, Store> storeMap) {
        String searchLower = (search != null && !search.isBlank()) ? search.toLowerCase() : null;
        // Pre-load matching items for ALL expenses in one query when searching (avoids N+1)
        Map<Long, List<ExpenseItem>> itemsByExpenseId = searchLower != null
                ? expenseService.getItemsByExpenseId(expenses)
                : Map.of();
        List<EnrichedExpense> enriched = new ArrayList<>();
        for (Expense e : expenses) {
            Store store = e.getStoreId() != null ? storeMap.get(e.getStoreId()) : null;
            String storeName = store != null ? store.getName() : null;
            String storeWebsite = store != null ? store.getWebsite() : null;
            String cat = e.getCategory() != null ? e.getCategory() : "Uncategorized";

            EnrichedExpense.Builder builder = EnrichedExpense.builder()
                    .id(e.getId())
                    .userId(e.getUserId())
                    .type(e.getType())
                    .transactionDatetime(e.getTransactionDatetime())
                    .amount(e.getAmount())
                    .currency(e.getCurrency())
                    .amountInBase(e.getAmountInBase())
                    .exchangeRate(e.getExchangeRate())
                    .receiptNumber(e.getReceiptNumber())
                    .category(e.getCategory())
                    .tags(e.getTags())
                    .notes(e.getNotes())
                    .status(e.getStatus())
                    .imagePath(e.getImagePath())
                    .attachments(e.getAttachments())
                    .deleted(e.isDeleted())
                    .createdAt(e.getCreatedAt())
                    .updatedAt(e.getUpdatedAt())
                    .scannedAt(e.getScannedAt())
                    .urlId(e.getUrlId())
                    .storeName(storeName)
                    .storeWebsite(storeWebsite)
                    .country(store != null ? store.getCountry() : null)
                    .countryName(store != null && store.getCountry() != null
                            ? countryService.getName(store.getCountry()) : null)
                    .displayName(storeName != null && !storeName.isBlank()
                            ? cat + " \u2014 " + storeName : cat);

            if (searchLower != null) {
                List<MatchingItem> matchingItems = getMatchingItems(
                        itemsByExpenseId.getOrDefault(e.getId(), List.of()), searchLower);
                if (!matchingItems.isEmpty()) {
                    builder.matchingItems(matchingItems);
                }
            }

            enriched.add(builder.build());
        }
        return enriched;
    }

    private List<MatchingItem> getMatchingItems(List<ExpenseItem> items, String searchLower) {
        return items.stream()
                .filter(i -> i.getItemName() != null && i.getItemName().toLowerCase().contains(searchLower))
                .map(i -> new MatchingItem(i.getItemName(), i.getUnitPrice(), i.getQuantity(), i.getTotalPrice()))
                .toList();
    }

    // --- DTO → Entity mappers ---

    private static Expense toExpense(ExpenseRequest r) {
        Expense e = new Expense();
        e.setTransactionDatetime(r.getTransactionDatetime());
        e.setAmount(r.getAmount());
        e.setCurrency(r.getCurrency());
        e.setReceiptNumber(r.getReceiptNumber());
        e.setCategory(r.getCategory());
        e.setTags(r.getTags());
        e.setNotes(r.getNotes());
        e.setExchangeRate(r.getExchangeRate());
        if (r.getAttachments() != null && !r.getAttachments().isEmpty()) {
            throw new IllegalArgumentException("Upload attachments through the attachment endpoint");
        }
        return e;
    }

    private static ExpenseItem toExpenseItem(ExpenseItemRequest r) {
        ExpenseItem item = new ExpenseItem();
        item.setItemName(r.getItemName());
        item.setQuantity(r.getQuantity());
        item.setUnitPrice(r.getUnitPrice());
        if (r.getAdjustment() != null) item.setAdjustment(r.getAdjustment());
        return item;
    }

    private static Store toStore(StoreRequest r) {
        Store s = new Store();
        s.setId(r.getId());
        s.setName(r.getName());
        s.setAddress(r.getAddress());
        s.setCity(r.getCity());
        s.setCountry(r.getCountry());
        s.setPostalCode(r.getPostalCode());
        s.setPhoneNumber(r.getPhoneNumber());
        s.setWebsite(r.getWebsite());
        s.setLatitude(r.getLatitude());
        s.setLongitude(r.getLongitude());
        s.setSourceId(r.getSourceId());
        return s;
    }

    private static List<String> nonBlank(List<String> values) {
        if (values == null) return List.of();
        return values.stream().filter(v -> v != null && !v.isBlank()).toList();
    }

    private static boolean matchesSimilarExpense(Expense candidate,
                                                 Expense target,
                                                 String targetStoreName,
                                                 String targetStoreAddress,
                                                 Map<Long, Store> storeMap) {
        boolean sameStore = target.getStoreId() != null && Objects.equals(candidate.getStoreId(), target.getStoreId());
        if (sameStore) return true;

        if (targetStoreName == null) return false;
        Store candidateStore = candidate.getStoreId() != null ? storeMap.get(candidate.getStoreId()) : null;
        String candidateName = normalizeStoreName(candidateStore != null ? candidateStore.getName() : null);
        if (candidateName == null || !candidateName.equals(targetStoreName)) return false;

        String candidateAddress = normalizeStoreAddress(candidateStore);
        return !Objects.equals(candidateAddress, targetStoreAddress);
    }

    private static String normalizeStoreName(String value) {
        if (value == null) return null;
        String normalized = value.trim().toLowerCase();
        return normalized.isEmpty() ? null : normalized;
    }

    private static String normalizeStoreAddress(Store store) {
        if (store == null) return null;
        return Stream.of(store.getAddress(), store.getCity(), store.getCountry(), store.getPostalCode())
                .filter(Objects::nonNull)
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .map(String::toLowerCase)
                .collect(java.util.stream.Collectors.joining("|"));
    }

    private static String formatStoreAddress(Store store) {
        if (store == null) return null;
        String value = Stream.of(store.getAddress(), store.getCity(), store.getCountry(), store.getPostalCode())
                .filter(Objects::nonNull)
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .collect(java.util.stream.Collectors.joining(", "));
        return value.isEmpty() ? null : value;
    }

    private String escapeCsv(String val) {
        if (val == null) return "";
        if (val.contains(",") || val.contains("\"") || val.contains("\n")) {
            return "\"" + val.replace("\"", "\"\"") + "\"";
        }
        return val;
    }
}

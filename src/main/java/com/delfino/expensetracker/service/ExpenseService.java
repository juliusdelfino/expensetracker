package com.delfino.expensetracker.service;

import com.delfino.expensetracker.exception.AiQuotaExceededException;
import com.delfino.expensetracker.exception.ResourceNotFoundException;
import com.delfino.expensetracker.model.AiUsageType;
import com.delfino.expensetracker.model.Expense;
import com.delfino.expensetracker.model.ExpenseItem;
import com.delfino.expensetracker.model.ExpenseStatus;
import com.delfino.expensetracker.model.ExpenseType;
import com.delfino.expensetracker.model.Store;
import com.delfino.expensetracker.model.User;
import com.delfino.expensetracker.model.UserRole;
import com.delfino.expensetracker.repository.ExpenseItemRepository;
import com.delfino.expensetracker.repository.ExpenseRepository;
import com.delfino.expensetracker.repository.StoreRepository;
import com.delfino.expensetracker.repository.UserRepository;
import com.delfino.expensetracker.util.MoneyUtils;
import com.delfino.expensetracker.util.ReceiptStorageUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.authorization.AuthorizationDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

@Service
public class ExpenseService {

    private static final Logger log = LoggerFactory.getLogger(ExpenseService.class);
    private static final String EXPENSE_NOT_FOUND = "Expense not found";
    private static final int NON_ADMIN_DAILY_DATA_IMPORT_LIMIT = 50;

    private final ExpenseRepository expenseRepository;
    private final ExpenseItemRepository expenseItemRepository;
    private final StoreRepository storeRepository;
    private final CurrencyService currencyService;
    private final OcrService ocrService;
    private final ExpenseOcrQueueService expenseOcrQueueService;
    private final UserRepository userRepository;
    private final SupportedCurrencyService supportedCurrencyService;
    private final CountryService countryService;
    private final AiUsageService aiUsageService;
    private final GeocodingService geocodingService;

    @Value("${app.data.dir:data}")
    private String dataDir;

    public ExpenseService(ExpenseRepository expenseRepository, ExpenseItemRepository expenseItemRepository,
                          StoreRepository storeRepository, CurrencyService currencyService,
                          OcrService ocrService, ExpenseOcrQueueService expenseOcrQueueService,
                          UserRepository userRepository, SupportedCurrencyService supportedCurrencyService,
                          CountryService countryService, AiUsageService aiUsageService,
                          GeocodingService geocodingService) {
        this.expenseRepository = expenseRepository;
        this.expenseItemRepository = expenseItemRepository;
        this.storeRepository = storeRepository;
        this.currencyService = currencyService;
        this.ocrService = ocrService;
        this.expenseOcrQueueService = expenseOcrQueueService;
        this.userRepository = userRepository;
        this.supportedCurrencyService = supportedCurrencyService;
        this.countryService = countryService;
        this.aiUsageService = aiUsageService;
        this.geocodingService = geocodingService;
    }

    public Expense createManualExpense(Expense expense, Long userId) {
        // Validate currency if provided

        if (!supportedCurrencyService.isSupported(expense.getCurrency())) {
            throw new IllegalArgumentException("Unsupported currency: " + expense.getCurrency());
        }
        expense.setCurrency(expense.getCurrency());
        User user = userRepository.findById(userId).orElse(null);
        if (expense.getType() == ExpenseType.DATA_IMPORT) {
            enforceDailyDataImportLimit(userId, user);
        }
        if (user != null && user.getBaseCurrency() == null) {
            user.setBaseCurrency(expense.getCurrency());
            userRepository.save(user);
        }
        expense.setUserId(userId);
        if (expense.getType() == null) {
            expense.setType(ExpenseType.MANUAL);
        }
        expense.setStatus(ExpenseStatus.COMPLETED);
        expense.setCreatedAt(LocalDateTime.now());
        expense.setUpdatedAt(LocalDateTime.now());
        expense.setUrlId(UUID.randomUUID().toString());
        if (expense.getAttachments() == null) expense.setAttachments(new ArrayList<>());
        if (expense.getTags() == null) expense.setTags(new ArrayList<>());
        computeCurrency(expense, userId);
        return expenseRepository.save(expense);
    }

    public boolean canCreateDataImport(Long userId) {
        User user = userRepository.findById(userId).orElse(null);
        if (user != null && user.getRole() == UserRole.ADMIN) return true;
        LocalDate today = LocalDate.now();
        long importedToday = expenseRepository.countByUserIdAndTypeAndCreatedAtBetween(
                userId,
                ExpenseType.DATA_IMPORT,
                today.atStartOfDay(),
                today.plusDays(1).atStartOfDay());
        return importedToday < NON_ADMIN_DAILY_DATA_IMPORT_LIMIT;
    }

    private void enforceDailyDataImportLimit(Long userId, User user) {
        if (user != null && user.getRole() == UserRole.ADMIN) return;
        LocalDate today = LocalDate.now();
        long importedToday = expenseRepository.countByUserIdAndTypeAndCreatedAtBetween(
                userId,
                ExpenseType.DATA_IMPORT,
                today.atStartOfDay(),
                today.plusDays(1).atStartOfDay());
        if (importedToday >= NON_ADMIN_DAILY_DATA_IMPORT_LIMIT) {
            throw new IllegalArgumentException("Daily data import limit reached (50 expenses). Please try again tomorrow.");
        }
    }

    public Expense createReceiptScanExpense(Long userId, String imagePath) {
        ensureOcrQuota(userId, 1);
        Expense expense = createReceiptScanExpenseInternal(userId, imagePath);

        ocrService.processReceipt(expense.getId(), imagePath);
        return expense;
    }

    public List<Expense> createReceiptScanExpensesBatch(Long userId, List<String> imagePaths, boolean queueEnabled) {
        ensureOcrQuota(userId, imagePaths.size());
        List<Expense> expenses = imagePaths.stream()
                .map(path -> createReceiptScanExpenseInternal(userId, path))
                .toList();

        if (queueEnabled) {
            expenseOcrQueueService.processOcrQueue(expenses);
        } else {
            expenses.forEach(expense -> ocrService.processReceipt(expense.getId(), expense.getImagePath()));
        }
        return expenses;
    }

    private Expense createReceiptScanExpenseInternal(Long userId, String imagePath) {
        Expense expense = new Expense();
        expense.setUserId(userId);
        expense.setType(ExpenseType.RECEIPT_SCAN);
        expense.setStatus(ExpenseStatus.PROCESSING);
        expense.setImagePath(imagePath);
        expense.setDeleted(false);
        expense.setAttachments(new ArrayList<>());
        expense.setTags(new ArrayList<>());
        expense.setScannedAt(LocalDateTime.now());
        expense.setCreatedAt(LocalDateTime.now());
        expense.setUpdatedAt(LocalDateTime.now());
        expense.setUrlId(UUID.randomUUID().toString());
        expenseRepository.save(expense);
        return expense;
    }

    private void ensureOcrQuota(Long userId, int requestedUnits) {
        AiUsageService.QuotaCheckResult quota = aiUsageService.checkQuota(userId, AiUsageType.OCR, requestedUnits);
        if (!quota.allowed()) {
            throw new AiQuotaExceededException(
                    AiUsageType.OCR,
                    quota.usageCount(),
                    quota.quota(),
                    quota.requestedUnits());
        }
    }


    @Transactional
    public Expense updateExpense(String urlId, Expense updates, long userId) {
        Expense expense = expenseRepository.findByUrlId(urlId)
                .orElseThrow(() -> new IllegalStateException(EXPENSE_NOT_FOUND));
        if (expense.getUserId() != userId) throw new AuthorizationDeniedException("Not authorized");

        String previousCurrency = expense.getCurrency();
        LocalDate previousRateDate = expense.getTransactionDatetime() != null
                ? expense.getTransactionDatetime().toLocalDate()
                : null;

        if (updates.getTransactionDatetime() != null) expense.setTransactionDatetime(updates.getTransactionDatetime());
        if (updates.getAmount() != null) expense.setAmount(updates.getAmount());
        if (updates.getCurrency() != null) {
            String c = updates.getCurrency();
            if (StringUtils.hasText(c)) {
                if (!supportedCurrencyService.isSupported(c)) {
                    throw new IllegalArgumentException("Unsupported currency: " + c);
                }
                expense.setCurrency(c.toUpperCase());
            }
        }
        if (updates.getReceiptNumber() != null) expense.setReceiptNumber(updates.getReceiptNumber());
        if (updates.getCategory() != null) expense.setCategory(updates.getCategory());
        if (updates.getTags() != null) expense.setTags(updates.getTags());
        if (updates.getNotes() != null) expense.setNotes(updates.getNotes());
        if (updates.getExchangeRate() != null) expense.setExchangeRate(updates.getExchangeRate());

        boolean currencyChanged = StringUtils.hasText(updates.getCurrency())
                && !Objects.equals(
                previousCurrency == null ? null : previousCurrency.toUpperCase(Locale.ROOT),
                expense.getCurrency() == null ? null : expense.getCurrency().toUpperCase(Locale.ROOT));
        LocalDate currentRateDate = expense.getTransactionDatetime() != null
                ? expense.getTransactionDatetime().toLocalDate()
                : null;
        boolean rateDateChanged = !Objects.equals(previousRateDate, currentRateDate);

        // If currency/date changed and caller did not provide a new explicit rate,
        // force a fresh Frankfurter lookup in computeCurrency.
        if ((currencyChanged || rateDateChanged) && updates.getExchangeRate() == null) {
            expense.setExchangeRate(null);
        }

        expense.setUpdatedAt(LocalDateTime.now());
        computeCurrency(expense, userId);
        return expenseRepository.save(expense);
    }

    @Transactional
    public void softDelete(String urlId, long userId) {
        Expense expense = expenseRepository.findByUrlId(urlId)
                .orElseThrow(() -> new IllegalStateException(EXPENSE_NOT_FOUND));
        if (expense.getUserId() != userId) throw new AuthorizationDeniedException("Not authorized");
        expense.setDeleted(true);
        expense.setUpdatedAt(LocalDateTime.now());
        expenseRepository.save(expense);
        expenseItemRepository.softDeleteByExpenseId(expense.getId());
    }

    @Transactional
    public void restore(String urlId, long userId) {
        Expense expense = expenseRepository.findByUrlId(urlId)
                .orElseThrow(() -> new IllegalStateException(EXPENSE_NOT_FOUND));
        if (expense.getUserId() != userId) throw new AuthorizationDeniedException("Not authorized");
        expense.setDeleted(false);
        expense.setUpdatedAt(LocalDateTime.now());
        expenseRepository.save(expense);
        expenseItemRepository.restoreByExpenseId(expense.getId());
    }

    public void retryOcr(String urlId, long userId) {
        Expense expense = expenseRepository.findByUrlId(urlId)
                .orElseThrow(() -> new IllegalStateException(EXPENSE_NOT_FOUND));
        if (expense.getUserId() != userId) throw new AuthorizationDeniedException("Not authorized");
        expense.setStatus(ExpenseStatus.PROCESSING);
        expense.setUpdatedAt(LocalDateTime.now());
        expense.setNotes("");
        expenseRepository.save(expense);
        ocrService.processReceipt(expense.getId(), expense.getImagePath());
    }

    @Transactional
    public Expense duplicate(String urlId, long userId) {
        Expense original = expenseRepository.findByUrlId(urlId)
                .orElseThrow(() -> new IllegalStateException(EXPENSE_NOT_FOUND));
        if (original.getUserId() != userId) throw new AuthorizationDeniedException("Not authorized");
        if (original.getAttachments() != null && original.getAttachments().size() > 3) {
            throw new IllegalArgumentException("Remove attachments until there are at most 3 before duplicating");
        }

        Expense copy = new Expense();
        copy.setUserId(userId);
        copy.setType(original.getType());
        copy.setTransactionDatetime(original.getTransactionDatetime());
        copy.setAmount(original.getAmount());
        copy.setCurrency(original.getCurrency());
        copy.setAmountInBase(original.getAmountInBase());
        copy.setExchangeRate(original.getExchangeRate());
        copy.setReceiptNumber(null);
        copy.setCategory(original.getCategory());
        copy.setTags(new ArrayList<>(original.getTags() != null ? original.getTags() : List.of()));
        copy.setNotes(original.getNotes());
        copy.setStatus(ExpenseStatus.COMPLETED);
        copy.setImagePath(original.getImagePath());
        copy.setAttachments(new ArrayList<>(original.getAttachments() != null ? original.getAttachments() : List.of()));
        copy.setDeleted(false);
        copy.setStoreId(original.getStoreId()); // reuse same store
        copy.setCreatedAt(LocalDateTime.now());
        copy.setUpdatedAt(LocalDateTime.now());
        copy.setUrlId(UUID.randomUUID().toString());
        expenseRepository.save(copy);

        // Copy items
        List<ExpenseItem> originalItems = expenseItemRepository.findByExpenseIdAndDeletedFalse(original.getId());
        List<ExpenseItem> copiedItems = new ArrayList<>();
        for (ExpenseItem oi : originalItems) {
            ExpenseItem ci = new ExpenseItem();
            ci.setExpenseId(copy.getId());
            ci.setItemName(oi.getItemName());
            ci.setQuantity(oi.getQuantity());
            ci.setUnitPrice(oi.getUnitPrice());
            ci.setDeleted(false);
            copiedItems.add(ci);
        }
        if (!copiedItems.isEmpty()) expenseItemRepository.saveAll(copiedItems);

        return copy;
    }

    public void softDeleteItem(String urlId, Long itemId, long userId) {
        Expense expense = expenseRepository.findByUrlId(urlId)
                .orElseThrow(() -> new IllegalStateException(EXPENSE_NOT_FOUND));
        if (expense.getUserId() != userId) throw new AuthorizationDeniedException("Not authorized");

        ExpenseItem item = expenseItemRepository.findById(itemId)
                .orElseThrow(() -> new IllegalStateException("Item not found"));
        item.setDeleted(true);
        expenseItemRepository.save(item);
        recomputeTotal(expense.getId());
    }

    public void recomputeTotal(Long expenseId) {
        List<ExpenseItem> activeItems = expenseItemRepository.findByExpenseIdAndDeletedFalse(expenseId);
        BigDecimal total = activeItems.stream()
                .map(ExpenseItem::getTotalPrice)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        Expense expense = expenseRepository.findById(expenseId).orElse(null);
        if (expense != null) {
            expense.setAmount(total);
            expense.setUpdatedAt(LocalDateTime.now());
            // Recompute base amount
            if (expense.getExchangeRate() != null) {
                expense.setAmountInBase(total.multiply(expense.getExchangeRate()));
            }
            expenseRepository.save(expense);
        }
    }

    public List<Expense> search(Long userId, String query, boolean includeDeleted) {
        List<Expense> expenses = includeDeleted
                ? expenseRepository.findByUserId(userId)
                : expenseRepository.findByUserIdAndDeletedFalse(userId);
        if (query == null || query.isBlank()) {
            return expenses;
        }
        // Batch-load stores + items ONCE to avoid N+1 queries during filtering
        Map<Long, Store> storeMap = getStoreMapForUser(userId);
        Map<Long, List<ExpenseItem>> itemsByExpenseId = getItemsByExpenseId(expenses);
        return expenses.stream()
                .filter(e -> matchesSearch(e, query, storeMap, itemsByExpenseId))
                .toList();
    }

    public long countActiveExpenses(Long userId) {
        return expenseRepository.countByUserIdAndDeletedFalse(userId);
    }

    private boolean matchesSearch(Expense e, String query,
                                  Map<Long, Store> storeMap,
                                  Map<Long, List<ExpenseItem>> itemsByExpenseId) {
        String q = query.toLowerCase();
        // Match expense fields
        if (contains(e.getCategory(), q) || contains(e.getNotes(), q)
                || contains(e.getReceiptNumber(), q) || contains(e.getCurrency(), q)
                || (e.getAmount() != null && e.getAmount().toPlainString().contains(q))
                || (e.getTags() != null && e.getTags().stream().anyMatch(t -> t.toLowerCase().contains(q)))
                || (e.getTransactionDatetime() != null && e.getTransactionDatetime().toString().contains(q))) {
            return true;
        }
        // Match expense items (from the pre-loaded index)
        List<ExpenseItem> items = itemsByExpenseId.getOrDefault(e.getId(), List.of());
        if (items.stream().anyMatch(i -> contains(i.getItemName(), q))) {
            return true;
        }
        // Match store details (from the pre-loaded map)
        Store s = e.getStoreId() != null ? storeMap.get(e.getStoreId()) : null;
        if (s != null) {
            if (contains(s.getName(), q) || contains(s.getAddress(), q)
                    || contains(s.getCity(), q) || contains(s.getCountry(), q)) {
                return true;
            }
            // Match country name against the stored 2-letter code
            if (s.getCountry() != null) {
                String countryName = countryService.getName(s.getCountry());
                return countryName != null && countryName.toLowerCase().contains(q);
            }
        }
        return false;
    }

    /** Build a {storeId -> Store} map for a user with a single query. */
    public Map<Long, Store> getStoreMapForUser(Long userId) {
        Map<Long, Store> map = new HashMap<>();
        for (Store s : storeRepository.findByUserId(userId)) {
            map.put(s.getId(), s);
        }
        return map;
    }

    /** Build a {expenseId -> [items]} index for the given expenses with a single query. */
    public Map<Long, List<ExpenseItem>> getItemsByExpenseId(List<Expense> expenses) {
        if (expenses.isEmpty()) return Map.of();
        List<Long> ids = expenses.stream().map(Expense::getId).toList();
        Map<Long, List<ExpenseItem>> map = new HashMap<>();
        for (ExpenseItem item : expenseItemRepository.findByExpenseIdInAndDeletedFalse(ids)) {
            map.computeIfAbsent(item.getExpenseId(), k -> new ArrayList<>()).add(item);
        }
        return map;
    }

    private boolean contains(String field, String query) {
        return field != null && field.toLowerCase().contains(query);
    }

    @Transactional(rollbackFor = IOException.class)
    public String addAttachment(String urlId, long userId, String originalFilename, byte[] fileBytes) throws IOException {
        Expense expense = getOwnedExpenseForUpdate(urlId, userId);
        validateFilename(originalFilename);
        if (fileBytes.length == 0) throw new IllegalArgumentException("Attachment must not be empty");
        if (expense.getAttachments() == null) expense.setAttachments(new ArrayList<>());
        if (expense.getAttachments().size() >= 3) throw new IllegalArgumentException("Maximum 3 attachments allowed");
        if (expense.getAttachments().stream().anyMatch(path -> attachmentName(path).equals(originalFilename))) {
            throw new IllegalArgumentException("An attachment with this filename already exists");
        }
        Path attachDir = Path.of(dataDir, "attachments", expense.getUrlId(), UUID.randomUUID().toString());
        Files.createDirectories(attachDir);
        Path filePath = attachDir.resolve(originalFilename);
        Files.createFile(filePath);
        deleteOnRollback(filePath);
        Files.write(filePath, fileBytes, StandardOpenOption.TRUNCATE_EXISTING);
        expense.getAttachments().add(filePath.toString());
        expense.setUpdatedAt(LocalDateTime.now());
        expenseRepository.save(expense);
        return filePath.toString();
    }

    @Transactional
    public void removeAttachment(String urlId, long userId, String filename) {
        Expense expense = getOwnedExpenseForUpdate(urlId, userId);
        validateFilename(filename);
        String path = expense.getAttachments().stream()
                .filter(p -> attachmentName(p).equals(filename))
                .findFirst().orElseThrow(() -> new ResourceNotFoundException("Attachment not found"));
        expense.getAttachments().remove(path);
        expense.setUpdatedAt(LocalDateTime.now());
        expenseRepository.saveAndFlush(expense);
        if (expenseRepository.countByAttachmentPath(path) == 0) {
            deleteAfterCommit(ReceiptStorageUtils.resolveStoredPath(dataDir, path));
        }
    }

    @Transactional(rollbackFor = IOException.class)
    public void setManualReceipt(String urlId, long userId, byte[] bytes) throws IOException {
        Expense expense = getOwnedManualExpenseForUpdate(urlId, userId);
        String extension = receiptExtension(bytes);
        String relative = ReceiptStorageUtils.buildRelativePath(userId, LocalDate.now(), UUID.randomUUID(), "receipt" + extension);
        Path file = ReceiptStorageUtils.resolveStoredPath(dataDir, relative);
        Files.createDirectories(file.getParent());
        Files.createFile(file);
        deleteOnRollback(file);
        Files.write(file, bytes, StandardOpenOption.TRUNCATE_EXISTING);
        expense.setImagePath(relative);
        expense.setUpdatedAt(LocalDateTime.now());
        expenseRepository.save(expense);
    }

    @Transactional
    public void removeManualReceipt(String urlId, long userId) {
        Expense expense = getOwnedManualExpenseForUpdate(urlId, userId);
        expense.setImagePath(null);
        expense.setUpdatedAt(LocalDateTime.now());
        expenseRepository.save(expense);
    }

    private Expense getOwnedExpenseForUpdate(String urlId, long userId) {
        Expense expense = expenseRepository.findByUrlIdForUpdate(urlId)
                .orElseThrow(() -> new ResourceNotFoundException(EXPENSE_NOT_FOUND));
        if (expense.getUserId() != userId) throw new AuthorizationDeniedException("Not authorized");
        if (expense.isDeleted()) throw new ResourceNotFoundException(EXPENSE_NOT_FOUND);
        return expense;
    }

    private Expense getOwnedManualExpenseForUpdate(String urlId, long userId) {
        Expense expense = getOwnedExpenseForUpdate(urlId, userId);
        if (expense.getType() != ExpenseType.MANUAL) {
            throw new IllegalArgumentException("Receipt editing is only available for manual expenses");
        }
        return expense;
    }

    private static void validateFilename(String filename) {
        if (filename == null || filename.isBlank() || filename.equals(".") || filename.equals("..")
                || filename.contains("/") || filename.contains("\\")
                || filename.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("Invalid attachment filename");
        }
    }

    private static String attachmentName(String path) {
        String normalized = path.replace('\\', '/');
        return normalized.substring(normalized.lastIndexOf('/') + 1);
    }

    private static String receiptExtension(byte[] bytes) {
        if (bytes.length >= 5 && bytes[0] == '%' && bytes[1] == 'P' && bytes[2] == 'D'
                && bytes[3] == 'F' && bytes[4] == '-') return ".pdf";
        if (bytes.length >= 3 && bytes[0] == (byte) 0xff && bytes[1] == (byte) 0xd8
                && bytes[2] == (byte) 0xff) return ".jpg";
        if (bytes.length >= 8 && Arrays.equals(Arrays.copyOf(bytes, 8),
                new byte[]{(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a})) return ".png";
        if (bytes.length >= 6 && (new String(bytes, 0, 6, java.nio.charset.StandardCharsets.US_ASCII).equals("GIF87a")
                || new String(bytes, 0, 6, java.nio.charset.StandardCharsets.US_ASCII).equals("GIF89a"))) return ".gif";
        if (bytes.length >= 12 && new String(bytes, 0, 4, java.nio.charset.StandardCharsets.US_ASCII).equals("RIFF")
                && new String(bytes, 8, 4, java.nio.charset.StandardCharsets.US_ASCII).equals("WEBP")) return ".webp";
        throw new IllegalArgumentException("Receipt must be a PDF, JPEG, PNG, GIF or WebP image");
    }

    private void deleteOnRollback(Path path) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) deleteFile(path);
            }
        });
    }

    private void deleteAfterCommit(Path path) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                deleteFile(path);
            }
        });
    }

    private void deleteFile(Path path) {
        try {
            Files.deleteIfExists(path);
        } catch (IOException e) {
            log.warn("Could not delete file {}", path, e);
        }
    }

    private void computeCurrency(Expense expense, Long userId) {
        if (expense.getCurrency() == null || expense.getAmount() == null) return;
        String baseCurrency = userRepository.findById(userId).map(User::getBaseCurrency).orElse(null);
        if (expense.getCurrency().equalsIgnoreCase(baseCurrency)) {
            expense.setExchangeRate(BigDecimal.ONE);
            expense.setAmountInBase(expense.getAmount());
            return;
        }
        // If user provided an exchange rate (manual fallback), use it
        if (expense.getExchangeRate() != null) {
            expense.setAmountInBase(expense.getAmount().multiply(expense.getExchangeRate()));
            return;
        }
        LocalDate date = expense.getTransactionDatetime() != null
                ? expense.getTransactionDatetime().toLocalDate() : LocalDate.now();
        BigDecimal rate = currencyService.getRate(expense.getCurrency(), baseCurrency, date);
        if (rate != null) {
            expense.setExchangeRate(rate);
            expense.setAmountInBase(expense.getAmount().multiply(rate));
        }
    }

    // Item CRUD
    public ExpenseItem saveItem(String urlId, ExpenseItem item) {
        Expense expense = expenseRepository.findByUrlId(urlId)
                .orElseThrow(() -> new IllegalStateException(EXPENSE_NOT_FOUND));
        item.setExpenseId(expense.getId());
        item.setDeleted(false);
        // Round quantity/unitPrice to the precision allowed by ExpenseItem, folding any
        // rounding delta into adjustment so quantity*unitPrice+adjustment == original total.
        MoneyUtils.LineItemPricing pricing = MoneyUtils.normalizeLineItemPricing(
                item.getQuantity(), item.getUnitPrice(), item.getAdjustment());
        item.setQuantity(pricing.quantity());
        item.setUnitPrice(pricing.unitPrice());
        item.setAdjustment(pricing.adjustment());
        expenseItemRepository.save(item);
        recomputeTotal(expense.getId());
        return item;
    }

    /**
     * Save or reuse a store for an expense. If a store with matching key fields
     * (name, address, city, country, postalCode) already exists for this user, reuse it.
     * Otherwise create a new store.
     */
    public Store saveStore(String urlId, Store store, Long userId) {
        Expense expense = expenseRepository.findByUrlId(urlId)
                .orElseThrow(() -> new IllegalStateException(EXPENSE_NOT_FOUND));
        store.setUserId(userId);

        // If the client sends a known store ID, update that store directly
        if (store.getId() > 0) {
            Optional<Store> byId = storeRepository.findById(store.getId());
            if (byId.isPresent()) {
                Store existing = byId.get();
                // Update all mutable fields (not just phone/website)
                if (store.getName() != null) existing.setName(store.getName());
                if (store.getAddress() != null) existing.setAddress(store.getAddress());
                if (store.getCity() != null) existing.setCity(store.getCity());
                if (store.getCountry() != null) existing.setCountry(store.getCountry());
                if (store.getPostalCode() != null) existing.setPostalCode(store.getPostalCode());
                if (store.getPhoneNumber() != null) existing.setPhoneNumber(store.getPhoneNumber());
                if (store.getWebsite() != null) existing.setWebsite(store.getWebsite());
                if (store.getLatitude() != null) existing.setLatitude(store.getLatitude());
                if (store.getLongitude() != null) existing.setLongitude(store.getLongitude());
                if (store.getSourceId() != null) existing.setSourceId(store.getSourceId());
                Store saved = storeRepository.save(existing);
                expense.setStoreId(saved.getId());
                expense.setUpdatedAt(LocalDateTime.now());
                expenseRepository.save(expense);
                return saved;
            }
        }

        // No id provided — try to find an existing matching store for this user
        Optional<Store> existing = storeRepository.findMatchingStores(
                userId,
                store.getName(), store.getAddress(), store.getCity(),
                store.getCountry(), store.getPostalCode(), PageRequest.of(0, 1)).stream().findFirst();

        if (existing.isPresent()) {
            Store matched = getMatched(store, existing);
            storeRepository.save(matched);
            expense.setStoreId(matched.getId());
            expense.setUpdatedAt(LocalDateTime.now());
            expenseRepository.save(expense);
            return matched;
        }

        // Create new store
        Store saved = storeRepository.save(store);
        expense.setStoreId(saved.getId());
        expense.setUpdatedAt(LocalDateTime.now());
        expenseRepository.save(expense);
        geocodingService.geocodeStoreAsync(saved);
        return saved;
    }

    private static Store getMatched(Store store, Optional<Store> existing) {
        Store matched = existing.get();
        // Update mutable fields on the matched store
        if (store.getPhoneNumber() != null) matched.setPhoneNumber(store.getPhoneNumber());
        if (store.getWebsite() != null) matched.setWebsite(store.getWebsite());
        if (store.getLatitude() != null) matched.setLatitude(store.getLatitude());
        if (store.getLongitude() != null) matched.setLongitude(store.getLongitude());
        if (store.getSourceId() != null) matched.setSourceId(store.getSourceId());
        return matched;
    }

    /**
     * Derive the user's home city and country based on the city+country with the most expenses.
     * Only sets baseCity/baseCountry when they are currently null.
     * Returns the updated User, or the original if no change was needed.
     */
    public User deriveAndSetBaseLocation(Long userId) {
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) return null;

        // Only derive if baseCity and baseCountry are both null
        if (user.getBaseCity() != null && user.getBaseCountry() != null) {
            return user;
        }

        List<Expense> expenses = expenseRepository.findByUserIdAndDeletedFalse(userId);
        if (expenses.isEmpty()) return user;

        // Batch-load this user's stores in a single query (avoids N+1)
        Map<Long, Store> storeMap = getStoreMapForUser(userId);

        // Count expenses by city+country combination
        Map<String, Integer> locationCounts = new HashMap<>();
        Map<String, String> locationCity = new HashMap<>();
        Map<String, String> locationCountry = new HashMap<>();

        for (Expense e : expenses) {
            Store store = e.getStoreId() != null ? storeMap.get(e.getStoreId()) : null;
            if (store == null) continue;
            String city = store.getCity();
            String country = store.getCountry();
            if (city != null && !city.isBlank() && country != null && !country.isBlank()) {
                String key = city.toLowerCase() + "|" + country.toUpperCase();
                locationCounts.merge(key, 1, Integer::sum);
                locationCity.put(key, city);
                locationCountry.put(key, country);
            }
        }

        if (locationCounts.isEmpty()) return user;

        // Find the city+country with the most expenses
        String topKey = locationCounts.entrySet().stream()
                .max(Map.Entry.comparingByValue())
                .map(Map.Entry::getKey)
                .orElse(null);

        if (topKey != null) {
            String derivedCity = locationCity.get(topKey);
            String derivedCountry = locationCountry.get(topKey);

            if (user.getBaseCity() == null) user.setBaseCity(derivedCity);
            if (user.getBaseCountry() == null) user.setBaseCountry(derivedCountry);
            user.setUpdatedAt(LocalDateTime.now());
            userRepository.save(user);
            log.info("Derived base location for user {}: city={}, country={}", userId, derivedCity, derivedCountry);
        }

        return user;
    }
}

package com.delfino.expensetracker.controller;

import com.delfino.expensetracker.BaseControllerTest;
import com.delfino.expensetracker.model.ChatMessage;
import com.delfino.expensetracker.model.Expense;
import com.delfino.expensetracker.model.Report;
import com.delfino.expensetracker.model.ReportGroupBy;
import com.delfino.expensetracker.model.User;
import com.github.tomakehurst.wiremock.client.WireMock;
import com.github.tomakehurst.wiremock.stubbing.Scenario;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static com.github.tomakehurst.wiremock.client.WireMock.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Tests for ChatController.
 * All tests use the real ChatService; the Ollama LLM endpoint is stubbed via WireMock
 * so no service classes are mocked.
 */
class ChatControllerTest extends BaseControllerTest {

    // ==================== POST /api/chat ====================

    @Test
    void sendMessage_unauthenticated_returns401() throws Exception {
        mockMvc.perform(post("/api/chat")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("message", "hello"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("Not authenticated"));
    }

    @Test
    void sendMessage_blankMessage_returnsBadRequest() throws Exception {
        createTestUser("alice", "pass");
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(post("/api/chat")
                        .session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("message", "   "))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Message is required"));
    }

    @Test
    void sendMessage_missingMessage_returnsBadRequest() throws Exception {
        createTestUser("alice", "pass");
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(post("/api/chat")
                        .session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Message is required"));
    }

    @Test
    void sendMessage_authenticated_ollamaReturnsPlainText_responseSaved() throws Exception {
        // Default stub: Ollama returns plain text (already set in registerDefaultStubs)
        createTestUser("alice", "pass");
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(post("/api/chat")
                        .session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("message", "hello"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").exists())
                .andExpect(jsonPath("$.message.text").isString())
                .andExpect(jsonPath("$.expenseCards").isArray())
                .andExpect(jsonPath("$.expenseCards.length()").value(0))
                .andExpect(jsonPath("$.reportCards").isArray())
                .andExpect(jsonPath("$.reportCards.length()").value(0));

        // Both user message and bot reply should be persisted
        assertThat(chatMessageRepository.count()).isEqualTo(2);
        WIRE_MOCK.verify(postRequestedFor(urlPathEqualTo("/api/chat"))
                .withHeader("Authorization", equalTo("Bearer test-key"))
                .withRequestBody(matchingJsonPath("$.model", equalTo("gemma4:latest")))
                .withRequestBody(matchingJsonPath("$.options.temperature", equalTo("0.3"))));
    }

    @Test
    void sendMessage_ollamaReturnsExpenseJson_expenseSavedAndLinked() throws Exception {
        // Override the default Ollama stub to return an expense-creation JSON.
        // Pass plain Java string to ollamaChatResponse() which handles JSON escaping.
        String expenseJsonContent =
                "{\"expenses\":[{\"transactionDatetime\":\"2026-04-08T12:00:00\"," +
                "\"amount\":10.0,\"currency\":\"USD\",\"category\":\"Lunch\"," +
                "\"notes\":\"test expense\"}]," +
                "\"summary\":\"Recorded your lunch!\"}";

        WIRE_MOCK.stubFor(WireMock.post(urlPathEqualTo("/api/chat")).atPriority(1)
                .willReturn(okJson(ollamaChatResponse(expenseJsonContent))
                        .withHeader("Connection", "close")));

        createTestUser("alice", "pass");
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(post("/api/chat")
                        .session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("message", "lunch 10 USD"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expenseCards.length()").value(1))
                .andExpect(jsonPath("$.reportCards.length()").value(0))
                .andExpect(jsonPath("$.expenseCards[0].category").value("Lunch"))
                .andExpect(jsonPath("$.expenseCards[0].urlId").isString());

        // Expense should have been persisted by ChatService
        assertThat(expenseRepository.count()).isEqualTo(1);
    }

    @Test
    void sendMessage_userWithOpenAiModel_routesToOpenAiProvider() throws Exception {
        WIRE_MOCK.stubFor(WireMock.post(urlPathMatching("/(v1/)?chat/completions")).atPriority(1)
                .willReturn(okJson(openAiChatResponse("OpenAI provider reply"))
                        .withHeader("Connection", "close")));

        createTestUser("openai-user", "pass", "USD", com.delfino.expensetracker.model.UserRole.USER, "qwen3.5-397b-a17b");
        MockHttpSession session = loginAs("openai-user", "pass");

        mockMvc.perform(post("/api/chat")
                        .session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("message", "hello from openai"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message.text").value("OpenAI provider reply"));
    }

    @Test
    void sendMessage_openAiToolCall_sendsUserScopedResultBackToModel() throws Exception {
        User user = createTestUser("openai-user", "pass", "USD",
                com.delfino.expensetracker.model.UserRole.USER, "qwen3.5-397b-a17b");
        Expense ownExpense = createTestExpense(user.getId(), "Groceries", BigDecimal.valueOf(5), "USD");
        createTestItem(ownExpense.getId(), "Soy Sauce", BigDecimal.ONE, BigDecimal.valueOf(2.50));
        User otherUser = createTestUser("other-user", "pass");
        Expense otherExpense = createTestExpense(otherUser.getId(), "Groceries", BigDecimal.valueOf(99), "USD");
        createTestItem(otherExpense.getId(), "Soy Sauce", BigDecimal.ONE, BigDecimal.valueOf(99));

        WIRE_MOCK.stubFor(WireMock.post(urlPathMatching("/(v1/)?chat/completions"))
                .inScenario("openai-tool")
                .whenScenarioStateIs(Scenario.STARTED)
                .atPriority(1)
                .withRequestBody(matchingJsonPath("$.model", equalTo("qwen3.5-397b-a17b")))
                .withRequestBody(matchingJsonPath("$.temperature", equalTo("0.3")))
                .willReturn(okJson(openAiToolCallResponse("findItemPrice",
                        "{\"itemName\":\"soy sauce\",\"storeName\":\"\"}")))
                .willSetStateTo("tool-called"));
        WIRE_MOCK.stubFor(WireMock.post(urlPathMatching("/(v1/)?chat/completions"))
                .inScenario("openai-tool")
                .whenScenarioStateIs("tool-called")
                .atPriority(1)
                .withRequestBody(matchingJsonPath("$.messages[?(@.role == 'tool')]"))
                .withRequestBody(containing("2.50"))
                .withRequestBody(notContaining("99.00"))
                .willReturn(okJson(openAiChatResponse("Your soy sauce cost 2.50 USD."))));

        mockMvc.perform(post("/api/chat")
                        .session(loginAs("openai-user", "pass"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("message", "How much was soy sauce?"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message.text").value("Your soy sauce cost 2.50 USD."));

        WIRE_MOCK.verify(2, postRequestedFor(urlPathMatching("/(v1/)?chat/completions")));
    }

    @Test
    void sendMessage_chatQuotaExceeded_returns429AndDoesNotPersistMessage() throws Exception {
        User user = createTestUser("alice", "pass");
        aiUsageService.consume(user.getId(), com.delfino.expensetracker.model.AiUsageType.CHAT);
        aiUsageService.consume(user.getId(), com.delfino.expensetracker.model.AiUsageType.CHAT);
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(post("/api/chat")
                        .session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("message", "blocked"))))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("AI_CHAT_QUOTA_EXCEEDED"))
                .andExpect(jsonPath("$.type").value("CHAT"))
                .andExpect(jsonPath("$.quota").value(2))
                .andExpect(jsonPath("$.remaining").value(0));

        assertThat(chatMessageRepository.count()).isZero();
    }

    @Test
    void sendMessage_ollamaCallFails_returnsErrorMessage() throws Exception {
        // Override stub to simulate Ollama being unavailable
        WIRE_MOCK.stubFor(WireMock.post(urlPathEqualTo("/api/chat")).atPriority(1)
                .willReturn(serverError().withHeader("Connection", "close")));

        createTestUser("alice", "pass");
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(post("/api/chat")
                        .session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("message", "hello"))))
                .andExpect(status().isOk())  // ChatService catches exceptions and returns a graceful message
                .andExpect(jsonPath("$.message.text").value(
                        org.hamcrest.Matchers.containsString("trouble processing")));
    }

    // ==================== GET /api/chat/history ====================

    @Test
    void getHistory_unauthenticated_returns401() throws Exception {
        mockMvc.perform(get("/api/chat/history"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("Not authenticated"));
    }

    @Test
    void getHistory_defaultPagination_emptyHistory() throws Exception {
        createTestUser("alice", "pass");
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(get("/api/chat/history").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.messages").isArray())
                .andExpect(jsonPath("$.messages.length()").value(0))
                .andExpect(jsonPath("$.hasMore").value(false))
                .andExpect(jsonPath("$.total").value(0))
                .andExpect(jsonPath("$.expenses").isMap())
                .andExpect(jsonPath("$.reports").isMap());
    }

    @Test
    void getHistory_withMessages_returnsChronologicalList() throws Exception {
        User user = createTestUser("alice", "pass");
        saveChatMessage(user.getId(), "USER", "What did I spend?", List.of(), List.of());
        saveChatMessage(user.getId(), "BOT", "You spent $50 on Food.", List.of(), List.of());
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(get("/api/chat/history?limit=10&offset=0").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.messages.length()").value(2))
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.hasMore").value(false));
    }

    @Test
    void getHistory_withLinkedExpenses_populatesExpenseMap() throws Exception {
        User user = createTestUser("alice", "pass");
        Expense expense = createTestExpense(user.getId(), "Food", BigDecimal.TEN, "USD");
        saveChatMessage(user.getId(), "BOT", "Here is your expense.", List.of(expense.getId()), List.of());
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(get("/api/chat/history").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expenses").isMap())
                // expense map keyed by expense ID string
                .andExpect(jsonPath("$.expenses['" + expense.getId() + "'].category").value("Food"))
                .andExpect(jsonPath("$.expenses['" + expense.getId() + "'].urlId").isString());
    }

    @Test
    void getHistory_withLinkedReports_populatesReportMap() throws Exception {
        User user = createTestUser("alice", "pass");
        Report report = saveReport(user.getId(), "Japan Trip Report");
        saveChatMessage(user.getId(), "BOT", "I created a report for your trip.", List.of(), List.of(report.getId()));
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(get("/api/chat/history").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reports").isMap())
                .andExpect(jsonPath("$.reports['" + report.getId() + "'].title").value("Japan Trip Report"))
                .andExpect(jsonPath("$.reports['" + report.getId() + "'].groupBy").value("KEYWORD"));
    }

    @Test
    void getHistory_pagination_hasMoreWhenNotLastPage() throws Exception {
        User user = createTestUser("alice", "pass");
        for (int i = 0; i < 5; i++) {
            saveChatMessage(user.getId(), "USER", "Message " + i, List.of(), List.of());
        }
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(get("/api/chat/history?limit=3&offset=0").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(5))
                .andExpect(jsonPath("$.hasMore").value(true));
    }

    // ---- Private helper ----

    private ChatMessage saveChatMessage(long userId, String role, String text, List<Long> linkedExpenseIds, List<Long> linkedReportIds) {
        ChatMessage msg = new ChatMessage();
        msg.setUserId(userId);
        msg.setRole(role);
        msg.setText(text);
        msg.setLinkedExpenseIds(linkedExpenseIds != null ? linkedExpenseIds : List.of());
        msg.setLinkedReportIds(linkedReportIds != null ? linkedReportIds : List.of());
        msg.setCreatedAt(LocalDateTime.now());
        return chatMessageRepository.save(msg);
    }

    private Report saveReport(long userId, String title) {
        Report report = new Report();
        report.setUserId(userId);
        report.setTitle(title);
        report.setDescription("Generated from chat");
        report.setExpenseIds(List.of());
        report.setChartDefinitions(objectMapper.createArrayNode());
        report.setGroupBy(ReportGroupBy.KEYWORD);
        report.setFilterSnapshot(objectMapper.createObjectNode().put("search", "japan"));
        report.setInsights(objectMapper.createArrayNode());
        report.setCreatedAt(LocalDateTime.now());
        report.setUpdatedAt(LocalDateTime.now());
        return reportRepository.save(report);
    }
}

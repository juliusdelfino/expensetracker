package com.delfino.expensetracker.service.ocr;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class OpenAiOcrProviderTest {

    private final OpenAiOcrProvider provider = new OpenAiOcrProvider(new ObjectMapper());

    @Test
    void buildPdfRequestBody_usesFileContentAndPreservesToolOptions() {
        Map<String, Object> body = provider.buildPdfRequestBody(
                "qwen3.8-flash", "Parse receipt", "pdf".getBytes(StandardCharsets.UTF_8),
                Map.of("type", "function"), true, true);
        JsonNode json = new ObjectMapper().valueToTree(body);

        assertThat(json.at("/messages/0/content/0/type").asText()).isEqualTo("file");
        assertThat(json.at("/messages/0/content/0/file/filename").asText()).isEqualTo("receipt.pdf");
        assertThat(json.at("/messages/0/content/0/file/file_data").asText())
                .isEqualTo("data:application/pdf;base64,cGRm");
        assertThat(json.at("/messages/0/content/1/text").asText()).isEqualTo("Parse receipt");
        assertThat(body).containsKeys("tools", "tool_choice").containsEntry("enable_thinking", false);
    }

    @Test
    void buildPdfRequestBody_withoutToolsOrThinkingFlag() {
        Map<String, Object> body = provider.buildPdfRequestBody(
                "qwen4-max", "Parse", new byte[]{1}, Map.of(), false, false);
        assertThat(body).doesNotContainKeys("tools", "tool_choice", "enable_thinking");
    }

    @Test
    void buildTextRequestBody_thinkingEnabled_doesNotForceToolChoiceObject() {
        Map<String, Object> body = provider.buildTextRequestBody(
                "qwen3.5-397b-a17b",
                "Parse receipt",
                "Total: 12.50 USD",
                Map.of("type", "function"),
                true,
                false
        );

        assertThat(body)
                .containsKey("tools")
                .doesNotContainKey("tool_choice");
    }

    @Test
    void buildTextRequestBody_thinkingDisabled_forcesSubmitReceiptToolChoice() {
        Map<String, Object> body = provider.buildTextRequestBody(
                "qwen3.5-397b-a17b",
                "Parse receipt",
                "Total: 12.50 USD",
                Map.of("type", "function"),
                true,
                true
        );

        assertThat(body).containsEntry("tool_choice", Map.of(
                "type", "function",
                "function", Map.of("name", "submit_receipt")
        ));
    }

    @Test
    void buildVisionRequestBody_thinkingEnabled_doesNotForceToolChoiceObject() {
        Map<String, Object> body = provider.buildVisionRequestBody(
                "qwen3.5-397b-a17b",
                "Parse receipt",
                List.of("img".getBytes(StandardCharsets.UTF_8)),
                "image/jpeg",
                Map.of("type", "function"),
                true,
                false
        );

        assertThat(body)
                .containsKey("tools")
                .doesNotContainKey("tool_choice");
    }
}

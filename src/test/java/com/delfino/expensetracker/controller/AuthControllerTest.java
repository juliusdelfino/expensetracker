package com.delfino.expensetracker.controller;

import com.delfino.expensetracker.BaseControllerTest;
import com.delfino.expensetracker.model.User;
import com.delfino.expensetracker.model.UserRole;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;

import java.util.Map;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AuthControllerTest extends BaseControllerTest {

    @Test
    void googleDisabledAndUsernameCanBeChanged() throws Exception {
        mockMvc.perform(get("/api/auth/google/status"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false));
        mockMvc.perform(post("/api/auth/google/start").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"agreed\":true}"))
                .andExpect(status().isNotFound());
        createTestUser("first", "pass");
        createTestUser("taken", "pass");
        MockHttpSession session = loginAs("first", "pass");
        mockMvc.perform(put("/api/user/profile").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"TAKEN\"}"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(put("/api/user/profile").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"new-name\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/auth/me").session(session))
                .andExpect(jsonPath("$.username").value("new-name"));
    }

    // ---- /api/auth/register ----

    @Test
    void passwordPolicyAppliesToRegistrationAndProfileWithoutChangingExistingPasswords() throws Exception {
        createTestUser("policy-user", "oldpass");
        MockHttpSession session = loginAs("policy-user", "oldpass");
        for (String password : List.of("Aa1!", "lowercase1!", "UPPERCASE1!", "NoDigits!", "NoSymbol1",
                "A1!" + "x".repeat(70), "Aa1!" + "é".repeat(35))) {
            mockMvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("username", "new-user", "password", password))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error").value(com.delfino.expensetracker.util.PasswordPolicy.MESSAGE));
            mockMvc.perform(put("/api/user/profile").session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("password", password, "email", "changed@example.com"))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error").value(com.delfino.expensetracker.util.PasswordPolicy.MESSAGE));
        }
        mockMvc.perform(put("/api/user/profile").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"        \"}"))
                .andExpect(status().isBadRequest());
        User user = userRepository.findByUsernameIgnoreCase("policy-user").orElseThrow();
        assertThat(passwordEncoder.matches("oldpass", user.getPasswordHash())).isTrue();
        assertThat(user.getEmail()).isNotEqualTo("changed@example.com");
        assertThat(userRepository.findByUsernameIgnoreCase("new-user")).isEmpty();
    }

    @Test
    void passwordPolicyAllowsExactLengthAndUtf8ByteBoundaries() throws Exception {
        for (String password : List.of("Abcdef1!", "Aa1!" + "x".repeat(68), "Aa1!" + "é".repeat(34))) {
            mockMvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("username", "user" + password.length(), "password", password))))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void register_success() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "username", "alice",
                                "password", "Secret123!",
                                "email", "alice@example.com",
                                "baseCurrency", "USD"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Registration successful"))
                .andExpect(jsonPath("$.userId").isNumber());

        assertThat(userRepository.findByUsernameIgnoreCase("alice")).isPresent();
    }

    @Test
    void register_defaultCurrencyWhenNotProvided() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "username", "bob",
                                "password", "Password1!"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Registration successful"));

        User saved = userRepository.findByUsernameIgnoreCase("bob").orElseThrow();
        assertThat(saved.getBaseCurrency()).isEqualTo("USD");
        assertThat(saved.getRole()).isEqualTo(UserRole.USER);
    }

    @Test
    void register_missingUsername_returnsBadRequest() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("password", "secret"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Username and password required"));
    }

    @Test
    void register_missingPassword_returnsBadRequest() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("username", "bob"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Username and password required"));
    }

    @Test
    void register_blankUsername_returnsBadRequest() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("username", "  ", "password", "secret"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Username and password required"));
    }

    @Test
    void register_duplicateUsername_returnsBadRequest() throws Exception {
        createTestUser("existing", "pass");

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "username", "EXISTING",
                                "password", "newpass"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Username already exists"));
    }

    @Test
    void register_unsupportedCurrency_returnsBadRequest() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "username", "charlie",
                                "password", "Password1!",
                                "baseCurrency", "INVALID"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Unsupported base currency: INVALID"));
    }

    // ---- /api/auth/login ----

    @Test
    void login_success() throws Exception {
        createTestUser("alice", "password123");

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "username", "alice",
                                "password", "password123"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Login successful"))
                .andExpect(jsonPath("$.userId").isNumber())
                .andExpect(jsonPath("$.username").value("alice"))
                .andExpect(jsonPath("$.baseCurrency").value("USD"));
    }

    @Test
    void login_wrongPassword_returns401() throws Exception {
        createTestUser("alice", "correctPass");

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "username", "alice",
                                "password", "wrongPass"
                        ))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("Invalid credentials"));
    }

    @Test
    void login_nonExistentUser_returns401() throws Exception {
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "username", "nobody",
                                "password", "pass"
                        ))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("Invalid credentials"));
    }

    // ---- /api/auth/logout ----

    @Test
    void logout_success() throws Exception {
        createTestUser("alice", "pass");
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(post("/api/auth/logout").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Logged out"));
    }

    @Test
    void logout_withoutSession_success() throws Exception {
        // Logout without a prior login should still return 200
        mockMvc.perform(post("/api/auth/logout"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Logged out"));
    }

    // ---- /api/auth/me ----

    @Test
    void me_authenticated_returnsUserData() throws Exception {
        createTestUser("alice", "pass", "USD", UserRole.ADMIN, "gpt-4.1-mini");
        MockHttpSession session = loginAs("alice", "pass");

        mockMvc.perform(get("/api/auth/me").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("alice"))
                .andExpect(jsonPath("$.email").value("alice@test.com"))
                .andExpect(jsonPath("$.baseCurrency").value("USD"))
                .andExpect(jsonPath("$.role").value("ADMIN"))
                .andExpect(jsonPath("$.aiModel").value("gpt-4.1-mini"))
                .andExpect(jsonPath("$.id").isNumber());
    }

    @Test
    void me_unauthenticated_returns401() throws Exception {
        mockMvc.perform(get("/api/auth/me"))
                .andExpect(status().isUnauthorized());
    }
}

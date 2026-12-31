package com.delfino.expensetracker.controller;

import com.delfino.expensetracker.BaseControllerTest;
import com.delfino.expensetracker.config.GoogleLoginConfig;
import com.delfino.expensetracker.model.User;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.TestPropertySource;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@TestPropertySource(properties = {
        "app.google.enabled=true",
        "app.google.client-id=test-client",
        "app.google.client-secret=test-secret"
})
class GoogleLoginIntegrationTest extends BaseControllerTest {
    @Test
    void authorizationValidatesState() throws Exception {
        MockHttpSession session = new MockHttpSession();
        String redirect = mockMvc.perform(get("/oauth2/authorization/google").session(session))
                .andExpect(status().is3xxRedirection()).andReturn().getResponse().getRedirectedUrl();
        assertThat(redirect).startsWith("https://accounts.google.com/").contains("state=", "openid");
        mockMvc.perform(get("/login/oauth2/code/google").session(session).param("code", "fake").param("state", "wrong"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/#/login?google=failed"));
    }

    private MockHttpSession pendingSession(Instant expiry) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(GoogleLoginConfig.PENDING_SIGNUP,
                new GoogleLoginConfig.PendingSignup("new-google-subject", "same@test.com",
                        "suggested", "signup-token", expiry));
        return session;
    }

    private String signupBody(String username, boolean agreed, String token) throws Exception {
        return objectMapper.writeValueAsString(java.util.Map.of(
                "username", username, "email", "same@test.com", "agreed", agreed, "token", token));
    }

    @Test
    void signupRequiresValidPendingSessionTokenAndConsentAndAllowsUsernameRetry() throws Exception {
        User existing = createTestUser("Taken", "pass");
        existing.setEmail("same@test.com");
        userRepository.save(existing);
        MockHttpSession session = pendingSession(Instant.now().plusSeconds(120));
        mockMvc.perform(get("/api/auth/google/signup").session(session))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.username").value("suggested"))
                .andExpect(jsonPath("$.email").value("same@test.com"))
                .andExpect(jsonPath("$.subject").doesNotExist());
        mockMvc.perform(post("/api/auth/google/signup").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(signupBody("new-name", true, "wrong")))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/auth/google/signup").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(signupBody("new-name", false, "signup-token")))
                .andExpect(status().isBadRequest());
        mockMvc.perform(post("/api/auth/google/signup").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(signupBody("  ", true, "signup-token")))
                .andExpect(status().isBadRequest());
        mockMvc.perform(post("/api/auth/google/signup").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"new-name\",\"email\":\"not-an-email\",\"agreed\":true,\"token\":\"signup-token\"}"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(post("/api/auth/google/signup").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(signupBody("taken", true, "signup-token")))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("Username already exists"));
        assertThat(userRepository.count()).isEqualTo(1);
        mockMvc.perform(post("/api/auth/google/signup").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(signupBody("new-name", true, "signup-token")))
                .andExpect(status().isOk());
        User created = userRepository.findByUsernameIgnoreCase("new-name").orElseThrow();
        assertThat(created.getGoogleSubject()).isEqualTo("new-google-subject");
        assertThat(created.getEmail()).isEqualTo("same@test.com");
        assertThat(userRepository.findById(existing.getId()).orElseThrow().getGoogleSubject()).isNull();
        assertThat(session.getAttribute("userId")).isEqualTo(created.getId());
        assertThat(session.getAttribute(GoogleLoginConfig.PENDING_SIGNUP)).isNull();
        mockMvc.perform(get("/api/auth/me").session(session)).andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("new-name"));
        mockMvc.perform(post("/api/auth/google/signup").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(signupBody("again", true, "signup-token")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void expiredOrAlreadyRegisteredIdentityCannotCreateAccount() throws Exception {
        MockHttpSession expired = pendingSession(Instant.now().minusSeconds(1));
        mockMvc.perform(get("/api/auth/google/signup").session(expired)).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/auth/google/signup").session(expired).contentType(MediaType.APPLICATION_JSON)
                        .content(signupBody("new-name", true, "signup-token")))
                .andExpect(status().isUnauthorized());
        User existing = createTestUser("existing", "pass");
        existing.setGoogleSubject("new-google-subject");
        userRepository.save(existing);
        MockHttpSession session = pendingSession(Instant.now().plusSeconds(120));
        mockMvc.perform(post("/api/auth/google/signup").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(signupBody("new-name", true, "signup-token")))
                .andExpect(status().isConflict());
        assertThat(userRepository.count()).isEqualTo(1);
    }

    @Test
    void loggedInSessionCannotCompleteAnotherGoogleSignup() throws Exception {
        User user = createTestUser("signed-in", "pass");
        MockHttpSession session = pendingSession(Instant.now().plusSeconds(120));
        session.setAttribute("userId", user.getId());
        mockMvc.perform(get("/api/auth/google/signup").session(session)).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/auth/google/signup").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(signupBody("new-name", true, "signup-token")))
                .andExpect(status().isUnauthorized());
        assertThat(userRepository.count()).isEqualTo(1);
        assertThat(session.getAttribute("userId")).isEqualTo(user.getId());
    }

    @Test
    void linkingRequiresAuthenticatedUserAndCorrectPassword() throws Exception {
        createTestUser("link-user", "secret");
        mockMvc.perform(post("/api/auth/google/link").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"secret\"}"))
                .andExpect(status().isUnauthorized());
        MockHttpSession session = loginAs("link-user", "secret");
        mockMvc.perform(post("/api/auth/google/link").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"wrong\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/auth/google/link").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"secret\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/oauth2/authorization/google").session(session))
                .andExpect(status().is3xxRedirection());
        assertThat(session.getAttribute("googleLinkUser")).isEqualTo(session.getAttribute("userId"));
        assertThat(session.getAttribute("googleLinkState")).isNotNull();
    }

    @Test
    void googleAccountCanSetPasswordThenDeleteItself() throws Exception {
        var user = createTestUser("google-user", "unavailable-password");
        user.setGoogleSubject("google-subject");
        userRepository.save(user);
        MockHttpSession session = new MockHttpSession();
        session.setAttribute("userId", user.getId());
        mockMvc.perform(put("/api/user/profile").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"New-password1!\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/user/delete-account").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"New-password1!\",\"confirmation\":\"DELETE\"}"))
                .andExpect(status().isOk());
        assertThat(userRepository.findById(user.getId())).isEmpty();
    }
}

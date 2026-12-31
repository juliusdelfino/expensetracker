package com.delfino.expensetracker.config;

import com.delfino.expensetracker.model.User;
import com.delfino.expensetracker.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.web.authentication.AuthenticationSuccessHandler;

import java.util.Optional;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class GoogleLoginConfigTest {
    private UserRepository users;
    private OidcUser google;
    private AuthenticationSuccessHandler handler;
    private MockHttpServletRequest request;
    private MockHttpServletResponse response;
    private MockHttpSession session;

    @BeforeEach
    void setUp() {
        users = mock(UserRepository.class);
        google = mock(OidcUser.class);
        when(google.getSubject()).thenReturn("google-subject");
        when(google.getFullName()).thenReturn("Example Person");
        when(google.getEmail()).thenReturn("same@example.com");
        when(google.getEmailVerified()).thenReturn(true);
        handler = new GoogleLoginConfig().googleSuccessHandler(users);
        request = new MockHttpServletRequest();
        session = new MockHttpSession();
        request.setSession(session);
        request.setParameter("state", "state-1");
        response = new MockHttpServletResponse();
    }

    private void succeed() throws Exception {
        handler.onAuthenticationSuccess(request, response, new TestingAuthenticationToken(google, null));
    }

    @Test
    void newGoogleUserIsSentToSignupWithoutCreatingAccount() throws Exception {
        when(users.findByGoogleSubject("google-subject")).thenReturn(Optional.empty());
        succeed();
        assertThat(response.getRedirectedUrl()).isEqualTo("/#/google-signup");
        assertThat(session.getAttribute("userId")).isNull();
        var pending = (GoogleLoginConfig.PendingSignup) session.getAttribute(GoogleLoginConfig.PENDING_SIGNUP);
        assertThat(pending.subject()).isEqualTo("google-subject");
        assertThat(pending.username()).isEqualTo("exampleperson");
        assertThat(pending.email()).isEqualTo("same@example.com");
        assertThat(pending.token()).isNotBlank();
        verify(users, never()).save(any());
        verify(users, never()).findByUsernameIgnoreCase(any());
    }

    @Test
    void unverifiedEmailIsNotPrefilled() throws Exception {
        when(google.getEmailVerified()).thenReturn(false);
        succeed();
        var pending = (GoogleLoginConfig.PendingSignup) session.getAttribute(GoogleLoginConfig.PENDING_SIGNUP);
        assertThat(pending.email()).isEmpty();
    }

    @Test
    void existingGoogleAccountSignsIn() throws Exception {
        User user = new User();
        user.setId(7);
        when(users.findByGoogleSubject("google-subject")).thenReturn(Optional.of(user));
        succeed();
        assertThat(session.getAttribute("userId")).isEqualTo(7L);
        verify(users, never()).save(any());
    }

    @Test
    void signedInUserCannotBeSwitchedOrLinkedWithoutBoundState() throws Exception {
        session.setAttribute("userId", 1L);
        session.setAttribute("googleLinkUser", 1L);
        session.setAttribute("googleLinkState", "other-state");
        session.setAttribute("googleLinkExpires", Instant.now().plusSeconds(120));
        succeed();
        assertThat(session.getAttribute("userId")).isEqualTo(1L);
        assertThat(response.getRedirectedUrl()).contains("google=failed");
        verify(users, never()).save(any());
    }

    @Test
    void explicitLinkBindsSubjectToSameSessionUser() throws Exception {
        User user = new User();
        user.setId(1);
        session.setAttribute("userId", 1L);
        session.setAttribute("googleLinkUser", 1L);
        session.setAttribute("googleLinkState", "state-1");
        session.setAttribute("googleLinkExpires", Instant.now().plusSeconds(120));
        when(users.findById(1L)).thenReturn(Optional.of(user));
        succeed();
        assertThat(user.getGoogleSubject()).isEqualTo("google-subject");
        assertThat(response.getRedirectedUrl()).contains("google=linked");
        verify(users).save(user);
    }

    @Test
    void alreadyLinkedSubjectCannotBeTakenOver() throws Exception {
        User user = new User();
        user.setId(1);
        User owner = new User();
        owner.setId(2);
        session.setAttribute("userId", 1L);
        session.setAttribute("googleLinkUser", 1L);
        session.setAttribute("googleLinkState", "state-1");
        session.setAttribute("googleLinkExpires", Instant.now().plusSeconds(120));
        when(users.findById(1L)).thenReturn(Optional.of(user));
        when(users.findByGoogleSubject("google-subject")).thenReturn(Optional.of(owner));
        succeed();
        assertThat(response.getRedirectedUrl()).contains("google=failed");
        verify(users, never()).save(any());
    }

    @Test
    void expiredLinkIntentCannotLink() throws Exception {
        session.setAttribute("userId", 1L);
        session.setAttribute("googleLinkUser", 1L);
        session.setAttribute("googleLinkState", "state-1");
        session.setAttribute("googleLinkExpires", Instant.now().minusSeconds(1));
        succeed();
        assertThat(response.getRedirectedUrl()).contains("google=failed");
        verify(users, never()).save(any());
    }
}

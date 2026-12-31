package com.delfino.expensetracker.config;

import com.delfino.expensetracker.model.User;
import com.delfino.expensetracker.repository.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;
import org.springframework.security.web.authentication.AuthenticationSuccessHandler;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.util.StringUtils;
import org.springframework.dao.DataIntegrityViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.LocalDateTime;
import java.time.Instant;
import java.io.Serializable;
import java.util.UUID;
import java.util.Locale;
import java.time.temporal.ChronoUnit;

@Configuration
@ConditionalOnProperty(name = "app.google.enabled", havingValue = "true")
public class GoogleLoginConfig {
    public static final String LINK_REQUEST = "googleLinkRequest";
    public static final String PENDING_SIGNUP = "googlePendingSignup";
    private static final String LINK_STATE = "googleLinkState";
    private static final String LINK_USER = "googleLinkUser";
    private static final String LINK_EXPIRES = "googleLinkExpires";
    private static final Logger log = LoggerFactory.getLogger(GoogleLoginConfig.class);
    public record LinkIntent(long userId, Instant expiresAt) implements Serializable {}
    public record PendingSignup(String subject, String email, String username, String token,
                                Instant expiresAt) implements Serializable {}

    @Bean
    ClientRegistrationRepository googleClientRegistration(
            @Value("${app.google.client-id:}") String clientId,
            @Value("${app.google.client-secret:}") String clientSecret,
            @Value("${app.google.redirect-uri:https://rizibo.com/login/oauth2/code/google}") String redirectUri) {
        if (!StringUtils.hasText(clientId) || !StringUtils.hasText(clientSecret)) {
            throw new IllegalStateException("Google login requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET");
        }
        ClientRegistration registration = ClientRegistration.withRegistrationId("google")
                .clientId(clientId).clientSecret(clientSecret)
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri(redirectUri).scope("openid", "profile", "email")
                .authorizationUri("https://accounts.google.com/o/oauth2/v2/auth")
                .tokenUri("https://oauth2.googleapis.com/token")
                .jwkSetUri("https://www.googleapis.com/oauth2/v3/certs")
                .userInfoUri("https://openidconnect.googleapis.com/v1/userinfo")
                .userNameAttributeName("sub").issuerUri("https://accounts.google.com")
                .clientName("Google").build();
        return new InMemoryClientRegistrationRepository(registration);
    }

    @Bean
    OAuth2AuthorizationRequestResolver googleAuthorizationResolver(ClientRegistrationRepository clients) {
        var delegate = new DefaultOAuth2AuthorizationRequestResolver(clients, "/oauth2/authorization");
        return new OAuth2AuthorizationRequestResolver() {
            @Override
            public OAuth2AuthorizationRequest resolve(HttpServletRequest request) {
                return bindLinkState(request, delegate.resolve(request));
            }

            @Override
            public OAuth2AuthorizationRequest resolve(HttpServletRequest request, String registrationId) {
                return bindLinkState(request, delegate.resolve(request, registrationId));
            }
        };
    }

    private static OAuth2AuthorizationRequest bindLinkState(HttpServletRequest request, OAuth2AuthorizationRequest authorization) {
        if (authorization == null) return null;
        HttpSession session = request.getSession();
        Object pendingLink = session.getAttribute(LINK_REQUEST);
        session.removeAttribute(LINK_REQUEST);
        session.removeAttribute(PENDING_SIGNUP);
        session.removeAttribute(LINK_STATE);
        session.removeAttribute(LINK_USER);
        session.removeAttribute(LINK_EXPIRES);
        if (pendingLink instanceof LinkIntent link && link.expiresAt().isAfter(Instant.now())
                && Long.valueOf(link.userId()).equals(session.getAttribute("userId"))) {
            session.setAttribute(LINK_STATE, authorization.getState());
            session.setAttribute(LINK_USER, link.userId());
            session.setAttribute(LINK_EXPIRES, link.expiresAt());
        }
        return authorization;
    }

    @Bean
    AuthenticationSuccessHandler googleSuccessHandler(UserRepository users) {
        return (request, response, authentication) -> {
            HttpSession session = request.getSession();
            Long currentUser = (Long) session.getAttribute("userId");
            Long linkUser = (Long) session.getAttribute(LINK_USER);
            String linkState = (String) session.getAttribute(LINK_STATE);
            Instant linkExpires = (Instant) session.getAttribute(LINK_EXPIRES);
            session.removeAttribute(LINK_USER);
            session.removeAttribute(LINK_STATE);
            session.removeAttribute(LINK_EXPIRES);
            var contextRepository = new HttpSessionSecurityContextRepository();
            SecurityContextHolder.clearContext();
            contextRepository.saveContext(SecurityContextHolder.createEmptyContext(), request, response);
            if (!(authentication.getPrincipal() instanceof OidcUser oidc) || !StringUtils.hasText(oidc.getSubject())) {
                response.sendRedirect("/#/login?google=failed");
                return;
            }
            String subject = oidc.getSubject();
            User existing = users.findByGoogleSubject(subject).orElse(null);
            if (linkUser != null && linkUser.equals(currentUser) && linkState != null
                    && linkExpires != null && linkExpires.isAfter(Instant.now())
                    && linkState.equals(request.getParameter("state"))) {
                User user = users.findById(linkUser).orElse(null);
                if (user == null || (existing != null && existing.getId() != user.getId())
                        || (user.getGoogleSubject() != null && !user.getGoogleSubject().equals(subject))) {
                    response.sendRedirect("/#/profile?tab=account&google=failed");
                    return;
                }
                user.setGoogleSubject(subject);
                user.setUpdatedAt(LocalDateTime.now());
                try {
                    users.save(user);
                } catch (DataIntegrityViolationException ex) {
                    log.warn("Google account linking conflict for user {}", user.getId());
                    response.sendRedirect("/#/profile?tab=account&google=failed");
                    return;
                }
                request.changeSessionId();
                response.sendRedirect("/#/profile?tab=account&google=linked");
                return;
            }
            if (currentUser != null) {
                response.sendRedirect("/#/profile?tab=account&google=failed");
                return;
            }
            if (existing == null) {
                String name = oidc.getFullName();
                String prefix = name == null ? "google" : name.replaceAll("[^A-Za-z0-9]+", "").toLowerCase(Locale.ROOT);
                if (prefix.isBlank()) prefix = "google";
                if (prefix.length() > 100) prefix = prefix.substring(0, 100);
                String email = oidc.getEmail();
                if (!Boolean.TRUE.equals(oidc.getEmailVerified()) || email == null || email.length() > 100) email = "";
                request.changeSessionId();
                session.setAttribute(PENDING_SIGNUP, new PendingSignup(subject, email, prefix,
                        UUID.randomUUID().toString(), Instant.now().plus(10, ChronoUnit.MINUTES)));
                response.sendRedirect("/#/google-signup");
                return;
            }
            request.changeSessionId();
            session.setAttribute("userId", existing.getId());
            response.sendRedirect("/#/dashboard");
        };
    }

    @Bean
    AuthenticationFailureHandler googleFailureHandler() {
        return (request, response, exception) -> {
            log.error("Google authentication failed", exception);
            HttpSession session = request.getSession(false);
            boolean linking = session != null && session.getAttribute("userId") != null;
            if (session != null) {
                session.removeAttribute(LINK_REQUEST);
                session.removeAttribute(LINK_STATE);
                session.removeAttribute(LINK_USER);
                session.removeAttribute(PENDING_SIGNUP);
                session.removeAttribute(LINK_EXPIRES);
            }
            response.sendRedirect(linking ? "/#/profile?tab=account&google=failed" : "/#/login?google=failed");
        };
    }
}

package com.delfino.expensetracker.controller;

import com.delfino.expensetracker.dto.auth.UserToken;
import com.delfino.expensetracker.dto.auth.LoginRequest;
import com.delfino.expensetracker.dto.auth.LoginResponse;
import com.delfino.expensetracker.dto.auth.RegisterRequest;
import com.delfino.expensetracker.dto.auth.RegisterResponse;
import com.delfino.expensetracker.dto.auth.UserProfileResponse;
import com.delfino.expensetracker.dto.common.ErrorResponse;
import com.delfino.expensetracker.dto.common.MessageResponse;
import com.delfino.expensetracker.model.User;
import com.delfino.expensetracker.model.UserRole;
import com.delfino.expensetracker.repository.UserRepository;
import com.delfino.expensetracker.service.SupportedCurrencyService;
import com.delfino.expensetracker.config.GoogleLoginConfig;
import com.delfino.expensetracker.util.PasswordPolicy;
import jakarta.servlet.http.HttpSession;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.http.CacheControl;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final SupportedCurrencyService supportedCurrencyService;
    @Value("${app.google.enabled:false}")
    private boolean googleEnabled;

    public AuthController(UserRepository userRepository, PasswordEncoder passwordEncoder, SupportedCurrencyService supportedCurrencyService) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.supportedCurrencyService = supportedCurrencyService;
    }

    @GetMapping("/google/status")
    public ResponseEntity<?> googleStatus(HttpSession session) {
        Long userId = (Long) session.getAttribute("userId");
        boolean linked = userId != null && userRepository.findById(userId)
                .map(user -> user.getGoogleSubject() != null).orElse(false);
        return ResponseEntity.ok(Map.of("enabled", googleEnabled, "linked", linked));
    }

    public record GoogleSignupRequest(String username, @Email @Size(max = 100) String email,
                                      Boolean agreed, String token) {}

    @GetMapping("/google/signup")
    public ResponseEntity<?> googleSignupDetails(HttpSession session) {
        GoogleLoginConfig.PendingSignup pending = pendingSignup(session);
        if (!googleEnabled || pending == null || session.getAttribute("userId") != null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).cacheControl(CacheControl.noStore())
                    .body(new ErrorResponse("Google signup has expired. Please sign in with Google again."));
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("username", pending.username(), "email", pending.email(), "token", pending.token()));
    }

    @PostMapping("/google/signup")
    public ResponseEntity<?> googleSignup(@Valid @RequestBody GoogleSignupRequest body, HttpServletRequest request) {
        HttpSession session = request.getSession();
        GoogleLoginConfig.PendingSignup pending = pendingSignup(session);
        if (!googleEnabled || pending == null || session.getAttribute("userId") != null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(new ErrorResponse("Google signup has expired. Please sign in with Google again."));
        }
        if (body.token() == null || !MessageDigest.isEqual(pending.token().getBytes(StandardCharsets.UTF_8),
                body.token().getBytes(StandardCharsets.UTF_8))) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(new ErrorResponse("Invalid signup request"));
        }
        if (!Boolean.TRUE.equals(body.agreed())) {
            return ResponseEntity.badRequest().body(new ErrorResponse("Agreement to the terms and privacy policy is required"));
        }
        String username = body.username() == null ? "" : body.username().trim();
        if (username.isBlank() || username.length() > 100) {
            return ResponseEntity.badRequest().body(new ErrorResponse("Username must be between 1 and 100 characters"));
        }
        if (userRepository.findByUsernameIgnoreCase(username).isPresent()) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(new ErrorResponse("Username already exists"));
        }
        if (userRepository.findByGoogleSubject(pending.subject()).isPresent()) {
            session.removeAttribute(GoogleLoginConfig.PENDING_SIGNUP);
            return ResponseEntity.status(HttpStatus.CONFLICT).body(new ErrorResponse("Google account is already registered. Please sign in again."));
        }
        User user = new User();
        user.setUsername(username);
        user.setEmail(body.email() == null ? "" : body.email().trim());
        user.setGoogleSubject(pending.subject());
        user.setPasswordHash(passwordEncoder.encode(UUID.randomUUID().toString()));

        user.setCreatedAt(LocalDateTime.now());
        user.setUpdatedAt(LocalDateTime.now());
        try {
            userRepository.save(user);
        } catch (DataIntegrityViolationException ex) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(new ErrorResponse("Username or Google account already exists. Please try again."));
        }
        session.removeAttribute(GoogleLoginConfig.PENDING_SIGNUP);
        request.changeSessionId();
        session.setAttribute("userId", user.getId());
        return ResponseEntity.ok(new MessageResponse("Account created"));
    }

    private GoogleLoginConfig.PendingSignup pendingSignup(HttpSession session) {
        Object value = session.getAttribute(GoogleLoginConfig.PENDING_SIGNUP);
        if (value instanceof GoogleLoginConfig.PendingSignup pending && pending.expiresAt().isAfter(Instant.now())) return pending;
        session.removeAttribute(GoogleLoginConfig.PENDING_SIGNUP);
        return null;
    }

    @PostMapping("/google/link")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> googleLink(@RequestBody LoginRequest body, UserToken token, HttpSession session) {
        if (!googleEnabled) return ResponseEntity.status(HttpStatus.NOT_FOUND).body(new ErrorResponse("Google login is not configured"));
        User user = userRepository.findById(token.getUserId()).orElse(null);
        if (user == null || body.password() == null || !passwordEncoder.matches(body.password(), user.getPasswordHash())) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(new ErrorResponse("Incorrect password"));
        }
        if (user.getGoogleSubject() != null) return ResponseEntity.status(HttpStatus.CONFLICT).body(new ErrorResponse("A Google account is already linked"));
        session.setAttribute(GoogleLoginConfig.LINK_REQUEST,
                new GoogleLoginConfig.LinkIntent(user.getId(), Instant.now().plus(10, ChronoUnit.MINUTES)));
        return ResponseEntity.ok(new MessageResponse("Google linking ready"));
    }

    @PostMapping("/register")
    public ResponseEntity<?> register(@RequestBody RegisterRequest body) {
        String username = body.username();
        String password = body.password();
        String email = body.email();
        String phone = body.phoneNumber();
        String baseCurrency = body.baseCurrency() != null ? body.baseCurrency() : "USD";

        if (username == null || password == null || username.isBlank() || password.isBlank()) {
            return ResponseEntity.badRequest().body(new ErrorResponse("Username and password required"));
        }
        if (userRepository.findByUsernameIgnoreCase(username).isPresent()) {
            return ResponseEntity.badRequest().body(new ErrorResponse("Username already exists"));
        }
        if (!PasswordPolicy.isValid(password)) {
            return ResponseEntity.badRequest().body(new ErrorResponse(PasswordPolicy.MESSAGE));
        }

        if (!baseCurrency.isBlank() && !supportedCurrencyService.isSupported(baseCurrency)) {
            return ResponseEntity.badRequest().body(new ErrorResponse("Unsupported base currency: " + baseCurrency));
        }

        User user = new User();
        user.setUsername(username);
        user.setPasswordHash(passwordEncoder.encode(password));
        user.setEmail(email);
        user.setPhoneNumber(phone);
        user.setBaseCurrency(baseCurrency);
        user.setRole(UserRole.USER);
        user.setCreatedAt(LocalDateTime.now());
        user.setUpdatedAt(LocalDateTime.now());
        userRepository.save(user);

        return ResponseEntity.ok(new RegisterResponse("Registration successful", user.getId()));
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody LoginRequest body, HttpSession session) {
        String username = body.username();
        String password = body.password();

        return userRepository.findByUsernameIgnoreCase(username)
                .filter(u -> passwordEncoder.matches(password, u.getPasswordHash()))
                .map(u -> {
                    session.setAttribute("userId", u.getId());
                    return ResponseEntity.ok((Object) new LoginResponse(
                            "Login successful",
                            u.getId(),
                            u.getUsername(),
                            u.getBaseCurrency()
                    ));
                })
                .orElse(ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(new ErrorResponse("Invalid credentials")));
    }

    @PostMapping("/logout")
    public ResponseEntity<MessageResponse> logout(HttpSession session) {
        session.invalidate();
        return ResponseEntity.ok(new MessageResponse("Logged out"));
    }

    @GetMapping("/me")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> me(UserToken user) {
        return userRepository.findById(user.getUserId())
                .map(u -> ResponseEntity.ok((Object) new UserProfileResponse(
                        u.getId(),
                        u.getUsername(),
                        u.getEmail(),
                        u.getPhoneNumber(),
                        u.getBaseCurrency(),
                        u.getBaseCity(),
                        u.getBaseCountry(),
                        u.getRole(),
                        u.getAiModel()
                )))
                .orElse(ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(new ErrorResponse("User not found")));
    }
}

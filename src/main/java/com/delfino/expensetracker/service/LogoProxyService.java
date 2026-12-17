package com.delfino.expensetracker.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

@Service
public class LogoProxyService {

    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(8);
    private static final Duration CACHE_TTL = Duration.ofDays(1);
    private static final Pattern DOMAIN_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9.-]*\\.[a-z]{2,}$");

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();
    private final ConcurrentHashMap<String, CachedLogo> cache = new ConcurrentHashMap<>();

    @Value("${logo-dev.token:}")
    private String logoDevToken;

    public Optional<LogoPayload> getLogo(String rawDomain) {
        String domain = normalizeDomain(rawDomain);
        if (domain == null || !StringUtils.hasText(logoDevToken)) {
            return Optional.empty();
        }

        Instant now = Instant.now();
        CachedLogo cached = cache.get(domain);
        if (cached != null) {
            if (cached.expiresAt().isAfter(now)) {
                return Optional.of(cached.payload());
            }
            cache.remove(domain, cached);
        }

        LogoPayload fetched = fetchLogo(domain);
        if (fetched == null) {
            return Optional.empty();
        }

        cache.put(domain, new CachedLogo(fetched, now.plus(CACHE_TTL)));
        return Optional.of(fetched);
    }

    private LogoPayload fetchLogo(String domain) {
        try {
            String encodedDomain = URLEncoder.encode(domain, StandardCharsets.UTF_8);
            String encodedToken = URLEncoder.encode(logoDevToken, StandardCharsets.UTF_8);
            URI uri = URI.create("https://img.logo.dev/" + encodedDomain + "?token=" + encodedToken);

            HttpRequest request = HttpRequest.newBuilder(uri)
                    .timeout(REQUEST_TIMEOUT)
                    .header("Accept", "image/*")
                    .GET()
                    .build();

            HttpResponse<byte[]> response = httpClient.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                return null;
            }

            byte[] body = response.body();
            if (body == null || body.length == 0) {
                return null;
            }

            String contentType = response.headers().firstValue("Content-Type").orElse("image/png");
            return new LogoPayload(body, contentType);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception ex) {
            return null;
        }
    }

    private String normalizeDomain(String rawDomain) {
        if (!StringUtils.hasText(rawDomain)) {
            return null;
        }

        String value = rawDomain.trim().toLowerCase(Locale.ROOT);
        if (value.startsWith("http://") || value.startsWith("https://")) {
            try {
                URI uri = URI.create(value);
                value = uri.getHost();
            } catch (Exception ignored) {
                return null;
            }
        }

        if (value == null || value.isBlank()) {
            return null;
        }

        int slashIdx = value.indexOf('/');
        if (slashIdx >= 0) {
            value = value.substring(0, slashIdx);
        }

        int portIdx = value.indexOf(':');
        if (portIdx >= 0) {
            value = value.substring(0, portIdx);
        }

        if (value.length() > 253 || value.contains("..") || !DOMAIN_PATTERN.matcher(value).matches()) {
            return null;
        }

        return value;
    }

    private record CachedLogo(LogoPayload payload, Instant expiresAt) {}

    public record LogoPayload(byte[] bytes, String contentType) {}
}


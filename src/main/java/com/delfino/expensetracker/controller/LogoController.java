package com.delfino.expensetracker.controller;

import com.delfino.expensetracker.service.LogoProxyService;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.concurrent.TimeUnit;

@RestController
@RequestMapping("/api/logos")
public class LogoController {

    private final LogoProxyService logoProxyService;

    public LogoController(LogoProxyService logoProxyService) {
        this.logoProxyService = logoProxyService;
    }

    @GetMapping("/{domain}")
    public ResponseEntity<byte[]> logo(@PathVariable String domain) {
        return logoProxyService.getLogo(domain)
                .map(payload -> ResponseEntity.ok()
                        .cacheControl(CacheControl.maxAge(1, TimeUnit.DAYS).cachePublic())
                        .contentType(MediaType.parseMediaType(payload.contentType()))
                        .body(payload.bytes()))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}


package com.delfino.expensetracker.util;

import java.nio.charset.StandardCharsets;

public final class PasswordPolicy {
    public static final String MESSAGE = "Password must be at least 8 characters and at most 72 UTF-8 bytes, "
            + "and include an ASCII uppercase letter, lowercase letter, number, and symbol.";

    private PasswordPolicy() {}

    public static boolean isValid(String password) {
        if (password == null || password.codePointCount(0, password.length()) < 8
                || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            return false;
        }
        return password.chars().anyMatch(c -> c >= 'A' && c <= 'Z')
                && password.chars().anyMatch(c -> c >= 'a' && c <= 'z')
                && password.chars().anyMatch(c -> c >= '0' && c <= '9')
                && password.chars().anyMatch(c -> (c >= '!' && c <= '/')
                    || (c >= ':' && c <= '@') || (c >= '[' && c <= '`')
                    || (c >= '{' && c <= '~'));
    }
}

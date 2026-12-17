package com.delfino.expensetracker.repository;

import com.delfino.expensetracker.model.Expense;
import com.delfino.expensetracker.model.ExpenseType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;


@Repository
public interface ExpenseRepository extends JpaRepository<Expense, Long> {

    List<Expense> findByUserIdAndDeletedFalse(Long userId);

    List<Expense> findByUserId(Long userId);

    List<Expense> findByUserIdAndDeletedTrue(Long userId);

    long countByUserIdAndDeletedFalse(Long userId);

    long countByUserIdAndDeletedTrue(Long userId);

    long countByUserIdAndTypeAndCreatedAtBetween(Long userId, ExpenseType type, LocalDateTime from, LocalDateTime to);

    Optional<Expense> findByUserIdAndImagePath(Long userId, String imagePath);

    Optional<Expense> findByUrlId(String urlId);
}

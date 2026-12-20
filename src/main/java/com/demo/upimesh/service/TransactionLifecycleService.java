package com.demo.upimesh.service;

import com.demo.upimesh.crypto.HybridCryptoService;
import com.demo.upimesh.model.MeshPacket;
import com.demo.upimesh.model.PaymentInstruction;
import com.demo.upimesh.model.Transaction;
import com.demo.upimesh.model.TransactionRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

@Service
public class TransactionLifecycleService {

    @Autowired private HybridCryptoService crypto;
    @Autowired private TransactionRepository transactions;

    @Transactional
    public Transaction recordCreated(MeshPacket packet, PaymentInstruction instruction) {
        String packetHash = crypto.hashCiphertext(packet.getCiphertext());
        Transaction transaction = transactions.findByPacketHash(packetHash)
                .orElseGet(() -> newTransaction(packetHash, packet.getCreatedAt()));
        applyInstruction(transaction, instruction);
        transaction.setStatus(Transaction.Status.CREATED);
        return transactions.save(transaction);
    }

    @Transactional
    public void markRelayed(MeshPacket packet) {
        String packetHash = crypto.hashCiphertext(packet.getCiphertext());
        transactions.findByPacketHash(packetHash).ifPresent(transaction -> {
            if (transaction.getStatus() == Transaction.Status.CREATED) {
                transaction.setStatus(Transaction.Status.RELAYED);
                transaction.setRelayedAt(Instant.now());
                transactions.save(transaction);
            }
        });
    }

    @Transactional
    public Transaction markSynced(String packetHash, MeshPacket packet,
                                  String bridgeNodeId, int hopCount) {
        Transaction transaction = transactions.findByPacketHash(packetHash)
                .orElseGet(() -> newTransaction(packetHash, packet.getCreatedAt()));
        if (isTerminal(transaction)) {
            return transaction;
        }

        transaction.setStatus(Transaction.Status.SYNCED);
        if (transaction.getSyncedAt() == null) {
            transaction.setSyncedAt(Instant.now());
        }
        transaction.setBridgeNodeId(bridgeNodeId);
        transaction.setHopCount(hopCount);
        return transactions.save(transaction);
    }

    @Transactional
    public void recordInstruction(String packetHash, PaymentInstruction instruction) {
        Transaction transaction = getOrCreate(packetHash);
        if (!isTerminal(transaction)) {
            applyInstruction(transaction, instruction);
            transactions.save(transaction);
        }
    }

    @Transactional
    public Transaction markSettled(String packetHash, PaymentInstruction instruction,
                                   String bridgeNodeId, int hopCount) {
        Transaction transaction = getOrCreate(packetHash);
        if (isTerminal(transaction)) {
            return transaction;
        }

        applyInstruction(transaction, instruction);
        transaction.setBridgeNodeId(bridgeNodeId);
        transaction.setHopCount(hopCount);
        transaction.setStatus(Transaction.Status.SETTLED);
        transaction.setSettledAt(Instant.now());
        return transactions.save(transaction);
    }

    @Transactional
    public Transaction markRejected(String packetHash, PaymentInstruction instruction,
                                    String bridgeNodeId, int hopCount, String reason) {
        Transaction transaction = getOrCreate(packetHash);
        if (isTerminal(transaction)) {
            return transaction;
        }

        if (instruction != null) {
            applyInstruction(transaction, instruction);
        }
        if (bridgeNodeId != null) {
            transaction.setBridgeNodeId(bridgeNodeId);
        }
        transaction.setHopCount(hopCount);
        transaction.setStatus(Transaction.Status.REJECTED);
        transaction.setRejectedAt(Instant.now());
        transaction.setRejectionReason(reason);
        return transactions.save(transaction);
    }

    private Transaction getOrCreate(String packetHash) {
        return transactions.findByPacketHash(packetHash)
                .orElseGet(() -> newTransaction(packetHash, null));
    }

    private Transaction newTransaction(String packetHash, Long packetCreatedAt) {
        Transaction transaction = new Transaction();
        transaction.setPacketHash(packetHash);
        transaction.setCreatedAt(packetCreatedAt == null
                ? Instant.now() : Instant.ofEpochMilli(packetCreatedAt));
        transaction.setStatus(Transaction.Status.CREATED);
        return transaction;
    }

    private void applyInstruction(Transaction transaction, PaymentInstruction instruction) {
        transaction.setSenderVpa(instruction.getSenderVpa());
        transaction.setReceiverVpa(instruction.getReceiverVpa());
        transaction.setAmount(instruction.getAmount());
        if (instruction.getSignedAt() != null) {
            transaction.setSignedAt(Instant.ofEpochMilli(instruction.getSignedAt()));
        }
    }

    private boolean isTerminal(Transaction transaction) {
        return transaction.getStatus() == Transaction.Status.SETTLED
                || transaction.getStatus() == Transaction.Status.REJECTED;
    }
}

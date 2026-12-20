package com.demo.upimesh.service;

import com.demo.upimesh.crypto.HybridCryptoService;
import com.demo.upimesh.model.MeshPacket;
import com.demo.upimesh.model.PaymentInstruction;
import com.demo.upimesh.model.Transaction;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Instant;

/**
 * Orchestrates the full server-side pipeline for one inbound packet from a
 * bridge node:
 *
 *   1. Hash the ciphertext.
 *   2. Try to claim that hash via the idempotency cache.
 *      - If already claimed: this is a duplicate. Drop it.
 *   3. Decrypt the ciphertext with the server's private key.
 *      - If decryption fails: tampered or junk. Reject.
 *   4. Check freshness — reject if signedAt is too old (replay protection).
 *   5. Hand off to SettlementService for the actual debit/credit.
 */
@Service
public class BridgeIngestionService {

    private static final Logger log = LoggerFactory.getLogger(BridgeIngestionService.class);

    @Autowired private HybridCryptoService crypto;
    @Autowired private IdempotencyService idempotency;
    @Autowired private SettlementService settlement;
    @Autowired private TransactionLifecycleService transactionLifecycle;

    @Value("${upi.mesh.packet-max-age-seconds:86400}")
    private long maxAgeSeconds;

    public IngestResult ingest(MeshPacket packet, String bridgeNodeId, int hopCount) {
        try {
            String packetHash = crypto.hashCiphertext(packet.getCiphertext());

            // ---- Idempotency gate ----
            if (!idempotency.claim(packetHash)) {
                log.info("DUPLICATE packet {} from bridge {} — dropped",
                        packetHash.substring(0, 12) + "...", bridgeNodeId);
                return IngestResult.duplicate(packetHash);
            }

            Transaction synced = transactionLifecycle.markSynced(
                    packetHash, packet, bridgeNodeId, hopCount);
            if (synced.getStatus() == Transaction.Status.SETTLED
                    || synced.getStatus() == Transaction.Status.REJECTED) {
                return IngestResult.duplicate(packetHash);
            }

            // ---- Decrypt ----
            PaymentInstruction instruction;
            try {
                instruction = crypto.decrypt(packet.getCiphertext());
            } catch (Exception e) {
                log.warn("Decryption failed for packet {}: {}",
                        packetHash.substring(0, 12) + "...", e.getMessage());
                Transaction rejected = transactionLifecycle.markRejected(
                        packetHash, null, bridgeNodeId, hopCount, "decryption_failed");
                return IngestResult.invalid(packetHash, "decryption_failed", rejected.getId());
            }
            transactionLifecycle.recordInstruction(packetHash, instruction);

            if (instruction.getAmount() == null) {
                Transaction rejected = transactionLifecycle.markRejected(
                        packetHash, instruction, bridgeNodeId, hopCount, "invalid_amount");
                return IngestResult.invalid(packetHash, "invalid_amount", rejected.getId());
            }

            // ---- Freshness check (replay protection) ----
            if (instruction.getSignedAt() == null) {
                Transaction rejected = transactionLifecycle.markRejected(
                        packetHash, instruction, bridgeNodeId, hopCount, "missing_signed_at");
                return IngestResult.invalid(packetHash, "missing_signed_at", rejected.getId());
            }
            long ageSeconds = (Instant.now().toEpochMilli() - instruction.getSignedAt()) / 1000;
            if (ageSeconds > maxAgeSeconds) {
                log.warn("Packet {} too old ({}s), rejected",
                        packetHash.substring(0, 12) + "...", ageSeconds);
                Transaction rejected = transactionLifecycle.markRejected(
                        packetHash, instruction, bridgeNodeId, hopCount, "stale_packet");
                return IngestResult.invalid(packetHash, "stale_packet", rejected.getId());
            }
            if (ageSeconds < -300) { // small clock-skew tolerance
                Transaction rejected = transactionLifecycle.markRejected(
                        packetHash, instruction, bridgeNodeId, hopCount, "future_dated");
                return IngestResult.invalid(packetHash, "future_dated", rejected.getId());
            }

            // ---- Settle ----
            try {
                Transaction tx = settlement.settle(instruction, packetHash, bridgeNodeId, hopCount);
                return tx.getStatus() == Transaction.Status.REJECTED
                        ? IngestResult.rejected(packetHash, tx)
                        : IngestResult.settled(packetHash, tx);
            } catch (IllegalArgumentException e) {
                Transaction rejected = transactionLifecycle.markRejected(
                        packetHash, instruction, bridgeNodeId, hopCount, "settlement_validation_failed");
                return IngestResult.invalid(packetHash, "settlement_validation_failed", rejected.getId());
            }

        } catch (Exception e) {
            log.error("Ingestion error: {}", e.getMessage(), e);
            return IngestResult.invalid("?", "internal_error: " + e.getMessage());
        }
    }

    public record IngestResult(String outcome, String packetHash, String reason, Long transactionId) {
        public static IngestResult settled(String hash, Transaction tx) {
            return new IngestResult("SETTLED", hash, null, tx.getId());
        }
        public static IngestResult rejected(String hash, Transaction tx) {
            return new IngestResult("REJECTED", hash, tx.getRejectionReason(), tx.getId());
        }
        public static IngestResult duplicate(String hash) {
            return new IngestResult("DUPLICATE_DROPPED", hash, null, null);
        }
        public static IngestResult invalid(String hash, String reason) {
            return new IngestResult("INVALID", hash, reason, null);
        }
        public static IngestResult invalid(String hash, String reason, Long transactionId) {
            return new IngestResult("INVALID", hash, reason, transactionId);
        }
    }
}

package com.demo.upimesh;

import com.demo.upimesh.crypto.HybridCryptoService;
import com.demo.upimesh.model.MeshPacket;
import com.demo.upimesh.model.Transaction;
import com.demo.upimesh.model.TransactionRepository;
import com.demo.upimesh.service.BridgeIngestionService;
import com.demo.upimesh.service.DemoService;
import com.demo.upimesh.service.IdempotencyService;
import com.demo.upimesh.service.MeshSimulatorService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.math.BigDecimal;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class TransactionLifecycleTest {

    @Autowired private DemoService demo;
    @Autowired private MeshSimulatorService mesh;
    @Autowired private BridgeIngestionService bridge;
    @Autowired private TransactionRepository transactions;
    @Autowired private HybridCryptoService crypto;
    @Autowired private IdempotencyService idempotency;

    @BeforeEach
    void resetMeshAndIdempotency() {
        mesh.resetMesh();
        idempotency.clear();
    }

    @Test
    void recordsCreatedRelayedSyncedAndSettledTimestamps() throws Exception {
        MeshPacket packet = demo.createPacket(
                "alice@demo", "bob@demo", new BigDecimal("25.00"), "1234", 5);
        String packetHash = crypto.hashCiphertext(packet.getCiphertext());

        Transaction created = transactions.findByPacketHash(packetHash).orElseThrow();
        assertEquals(Transaction.Status.CREATED, created.getStatus());
        assertNotNull(created.getCreatedAt());
        assertNull(created.getRelayedAt());
        assertNull(created.getSyncedAt());

        mesh.inject("phone-alice", packet);
        mesh.gossipOnce();

        Transaction relayed = transactions.findByPacketHash(packetHash).orElseThrow();
        assertEquals(Transaction.Status.RELAYED, relayed.getStatus());
        assertNotNull(relayed.getRelayedAt());

        BridgeIngestionService.IngestResult result =
                bridge.ingest(packet, "phone-bridge", 1);
        assertEquals("SETTLED", result.outcome());

        Transaction settled = transactions.findByPacketHash(packetHash).orElseThrow();
        assertEquals(Transaction.Status.SETTLED, settled.getStatus());
        assertNotNull(settled.getSyncedAt());
        assertNotNull(settled.getSettledAt());
        assertNull(settled.getRejectedAt());
        assertNull(settled.getRejectionReason());
    }

    @Test
    void recordsInsufficientBalanceAsRejectedWithReasonAndTimestamp() throws Exception {
        MeshPacket packet = demo.createPacket(
                "alice@demo", "bob@demo", new BigDecimal("999999.00"), "1234", 5);
        String packetHash = crypto.hashCiphertext(packet.getCiphertext());

        BridgeIngestionService.IngestResult result =
                bridge.ingest(packet, "phone-bridge", 1);

        assertEquals("REJECTED", result.outcome());
        assertEquals("insufficient_balance", result.reason());
        Transaction rejected = transactions.findByPacketHash(packetHash).orElseThrow();
        assertEquals(Transaction.Status.REJECTED, rejected.getStatus());
        assertNotNull(rejected.getSyncedAt());
        assertNotNull(rejected.getRejectedAt());
        assertNull(rejected.getSettledAt());
        assertEquals("insufficient_balance", rejected.getRejectionReason());
    }

    @Test
    void recordsUndecryptableSyncedPacketAsRejected() {
        MeshPacket packet = new MeshPacket();
        packet.setPacketId("invalid-packet");
        packet.setTtl(1);
        packet.setCreatedAt(Instant.now().toEpochMilli());
        packet.setCiphertext("not-base64");
        String packetHash = crypto.hashCiphertext(packet.getCiphertext());

        BridgeIngestionService.IngestResult result =
                bridge.ingest(packet, "phone-bridge", 1);

        assertEquals("INVALID", result.outcome());
        Transaction rejected = transactions.findByPacketHash(packetHash).orElseThrow();
        assertEquals(Transaction.Status.REJECTED, rejected.getStatus());
        assertEquals("decryption_failed", rejected.getRejectionReason());
        assertNotNull(rejected.getSyncedAt());
        assertNotNull(rejected.getRejectedAt());
        assertNull(rejected.getSenderVpa());
        assertNull(rejected.getAmount());
    }
}

package com.demo.upimesh;

import com.demo.upimesh.model.MeshPacket;
import com.demo.upimesh.service.DemoService;
import com.demo.upimesh.service.MeshSimulatorService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class MeshRoutingTest {

    @Autowired private DemoService demo;
    @Autowired private MeshSimulatorService mesh;

    @BeforeEach
    void resetMesh() {
        mesh.resetMesh();
    }

    @Test
    void routesOneHopPerRoundAndResumesAfterUnavailableDevicesReturn() throws Exception {
        MeshPacket packet = demo.createPacket(
                "alice@demo", "bob@demo", new BigDecimal("10.00"), "1234", 5);
        mesh.inject("phone-alice", packet);
        mesh.setDeviceAvailability("phone-stranger2", false);

        assertEquals(1, mesh.gossipOnce().transfers());
        assertTrue(mesh.getDevice("phone-stranger1").holds(packet.getPacketId()));
        assertFalse(mesh.getDevice("phone-stranger2").holds(packet.getPacketId()));
        assertEquals(0, mesh.gossipOnce().transfers());

        mesh.setDeviceAvailability("phone-stranger2", true);
        assertEquals(1, mesh.gossipOnce().transfers());
        assertEquals(3, packetAt("phone-stranger2", packet).getTtl());

        assertEquals(1, mesh.gossipOnce().transfers());
        assertEquals(2, packetAt("phone-stranger3", packet).getTtl());

        mesh.setDeviceAvailability("phone-bridge", false);
        assertEquals(0, mesh.gossipOnce().transfers());
        assertTrue(mesh.collectBridgeUploads().isEmpty());

        mesh.setDeviceAvailability("phone-bridge", true);
        assertEquals(1, mesh.gossipOnce().transfers());
        assertEquals(1, packetAt("phone-bridge", packet).getTtl());
        assertEquals(1, mesh.collectBridgeUploads().size());

        assertEquals(0, mesh.gossipOnce().transfers(),
                "already-held packets should not be transferred again");
    }

    private MeshPacket packetAt(String deviceId, MeshPacket original) {
        return mesh.getDevice(deviceId).getHeldPackets().stream()
                .filter(packet -> packet.getPacketId().equals(original.getPacketId()))
                .findFirst()
                .orElseThrow();
    }
}

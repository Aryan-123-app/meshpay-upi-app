"use client";

import Image from "next/image";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

type Device = {
  deviceId: string;
  hasInternet: boolean;
  online: boolean;
  neighbors: string[];
  packetCount: number;
  packetIds: string[];
};

type MeshState = { devices: Device[]; idempotencyCacheSize: number };
type Account = { vpa: string; holderName: string; balance: number | string };
type Transaction = {
  id: number;
  senderVpa: string | null;
  receiverVpa: string | null;
  amount: number | string | null;
  status: string;
  createdAt: string | null;
  relayedAt: string | null;
  syncedAt: string | null;
  settledAt: string | null;
  rejectedAt: string | null;
  bridgeNodeId: string | null;
  hopCount: number;
  rejectionReason: string | null;
};
type DashboardData = {
  mesh: MeshState;
  accounts: Account[];
  transactions: Transaction[];
};
type Theme = "light" | "dark";
type TransactionFilter = "ALL" | "CREATED" | "RELAYED" | "SYNCED" | "SETTLED" | "REJECTED";

const routeOrder = [
  "phone-alice",
  "phone-stranger1",
  "phone-stranger2",
  "phone-stranger3",
  "phone-bridge",
];

const accountAvatars = [
  "/avatars/alice.svg",
  "/avatars/bob.svg",
  "/avatars/carol.svg",
  "/avatars/dave.svg",
];

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || `Request failed with HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

function formatMoney(value: number | string | null | undefined) {
  if (value == null || value === "") return "—";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function statusClass(status: string) {
  return `status status-${status.toLowerCase().replaceAll("_", "-")}`;
}

function getTransactionTimeline(transaction: Transaction) {
  const status = transaction.status;
  const hasReachedRelay = ["RELAYED", "SYNCED", "SETTLED"].includes(status);
  const hasReachedSync = ["SYNCED", "SETTLED"].includes(status) || Boolean(transaction.syncedAt);
  const rejected = status === "REJECTED";

  return [
    { label: "Created", timestamp: transaction.createdAt, complete: Boolean(transaction.createdAt), failed: false },
    { label: "Relayed", timestamp: transaction.relayedAt, complete: Boolean(transaction.relayedAt) || hasReachedRelay, failed: false },
    { label: "Synced", timestamp: transaction.syncedAt, complete: Boolean(transaction.syncedAt) || hasReachedSync, failed: false },
    {
      label: rejected ? "Rejected" : "Settled",
      timestamp: rejected ? transaction.rejectedAt : transaction.settledAt,
      complete: rejected || status === "SETTLED",
      failed: rejected,
    },
  ];
}

function ErrorMessage({ message }: { message: string }) {
  if (!message) return null;
  return <div className="alert" role="alert">{message}</div>;
}

function AccountAvatar({ name, src, size = 48 }: { name: string; src: string; size?: number }) {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <span className="account-avatar">
      {imageFailed ? (
        <span className="account-avatar-fallback">{name.slice(0, 1).toUpperCase()}</span>
      ) : (
        <Image
          src={src}
          alt={`${name} character avatar`}
          width={size}
          height={size}
          sizes={`${size}px`}
          onError={() => setImageFailed(true)}
        />
      )}
    </span>
  );
}

export default function Home() {
  const [theme, setTheme] = useState<Theme>("dark");
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [activity, setActivity] = useState<string[]>([]);
  const [activeSection, setActiveSection] = useState("overview");
  const [transactionSearch, setTransactionSearch] = useState("");
  const [transactionFilter, setTransactionFilter] = useState<TransactionFilter>("ALL");
  const [transactionSort, setTransactionSort] = useState<"newest" | "oldest" | "amount">("newest");
  const [expandedTransactionId, setExpandedTransactionId] = useState<number | null>(null);
  const refreshInFlight = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedTheme = window.localStorage.getItem("meshpay-theme");
      if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const refreshDashboard = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    try {
      const [mesh, accounts, transactions] = await Promise.all([
        requestJson<MeshState>("/api/mesh/state"),
        requestJson<Account[]>("/api/accounts"),
        requestJson<Transaction[]>("/api/transactions"),
      ]);
      setData({ mesh, accounts, transactions });
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not load dashboard data: ${cause.message}`
          : "Could not load dashboard data.",
      );
    } finally {
      refreshInFlight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const firstRefresh = window.setTimeout(() => void refreshDashboard(), 0);
    const timer = window.setInterval(() => void refreshDashboard(), 5000);
    return () => {
      window.clearTimeout(firstRefresh);
      window.clearInterval(timer);
    };
  }, [refreshDashboard]);

  useEffect(() => {
    const sectionIds = ["overview", "mesh", "transactions", "accounts"];
    const sections = sectionIds
      .map((id) => document.getElementById(id))
      .filter((section): section is HTMLElement => section !== null);
    if (!sections.length) return;

    const observer = new IntersectionObserver(
      () => {
        const marker = window.innerHeight * 0.22;
        const current = sections.find((section) => {
          const bounds = section.getBoundingClientRect();
          return bounds.top <= marker && bounds.bottom > marker;
        });
        const next = sections.find((section) => section.getBoundingClientRect().top > marker);
        const sectionId = (current ?? next ?? sections[sections.length - 1]).id;
        setActiveSection(sectionId);
      },
      { rootMargin: "-15% 0px -70% 0px", threshold: 0 },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  function addActivity(message: string) {
    const timestamp = new Date().toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    setActivity((items) => [`${timestamp}  ${message}`, ...items].slice(0, 30));
  }

  function toggleTheme() {
    setTheme((current) => {
      const next = current === "dark" ? "light" : "dark";
      window.localStorage.setItem("meshpay-theme", next);
      return next;
    });
  }

  async function performAction(action: string, run: () => Promise<string>) {
    if (busyAction) return false;
    setBusyAction(action);
    setError("");
    try {
      addActivity(await run());
      await refreshDashboard();
      return true;
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "The action could not be completed.";
      setError(message);
      addActivity(`Action failed: ${message}`);
      return false;
    } finally {
      setBusyAction("");
    }
  }

  async function sendPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = {
      senderVpa: String(form.get("senderVpa")),
      receiverVpa: String(form.get("receiverVpa")),
      amount: Number(form.get("amount")),
      pin: String(form.get("pin")),
      ttl: 5,
      startDevice: "phone-alice",
    };

    const sent = await performAction("send", async () => {
      const result = await requestJson<{
        packetId: string;
        ttl: number;
        injectedAt: string;
      }>("/api/demo/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      return `Payment packet ${result.packetId.slice(0, 8)} created at ${result.injectedAt}.`;
    });
    if (sent) formElement.reset();
  }

  async function runGossip() {
    await performAction("gossip", async () => {
      const result = await requestJson<{ transfers: number }>("/api/mesh/gossip", {
        method: "POST",
      });
      return `Gossip round complete — ${result.transfers} packet transfer(s).`;
    });
  }

  async function flushBridges() {
    await performAction("flush", async () => {
      const result = await requestJson<{
        uploadsAttempted: number;
        results: Array<{ outcome: string; packetId: string }>;
      }>("/api/mesh/flush", { method: "POST" });
      const outcomes = result.results.map((item) => item.outcome).join(", ");
      return `${result.uploadsAttempted} bridge upload(s) processed${outcomes ? `: ${outcomes}` : "."}`;
    });
  }

  async function resetMesh() {
    await performAction("reset", async () => {
      await requestJson<{ status: string }>("/api/mesh/reset", { method: "POST" });
      return "Mesh packets and idempotency cache reset.";
    });
  }

  async function toggleDevice(device: Device) {
    const online = !device.online;
    await performAction(device.deviceId, async () => {
      await requestJson(
        `/api/mesh/devices/${encodeURIComponent(device.deviceId)}/availability?online=${online}`,
        { method: "POST" },
      );
      return `${device.deviceId} is now ${online ? "online" : "offline"}.`;
    });
  }

  const devices = [...(data?.mesh.devices ?? [])].sort((left, right) => {
    const leftIndex = routeOrder.indexOf(left.deviceId);
    const rightIndex = routeOrder.indexOf(right.deviceId);
    return (leftIndex < 0 ? routeOrder.length : leftIndex) -
      (rightIndex < 0 ? routeOrder.length : rightIndex);
  });
  const onlineDevices = devices.filter((device) => device.online).length;
  const settledCount =
    data?.transactions.filter((transaction) => transaction.status === "SETTLED")
      .length ?? 0;
  const pendingCount =
    data?.transactions.filter((transaction) =>
      ["CREATED", "RELAYED", "SYNCED"].includes(transaction.status),
    ).length ?? 0;
  const totalBalance =
    data?.accounts.reduce((total, account) => total + Number(account.balance), 0) ?? 0;
  const sortedAccounts = [...(data?.accounts ?? [])].sort(
    (left, right) => Number(right.balance) - Number(left.balance),
  );
  const visibleTransactions = [...(data?.transactions ?? [])]
    .filter((transaction) => {
      const matchesStatus =
        transactionFilter === "ALL" || transaction.status === transactionFilter;
      const searchable = [
        transaction.id,
        transaction.senderVpa,
        transaction.receiverVpa,
        transaction.bridgeNodeId,
        transaction.status,
      ].join(" ").toLowerCase();
      return matchesStatus && searchable.includes(transactionSearch.trim().toLowerCase());
    })
    .sort((left, right) => {
      if (transactionSort === "amount") return Number(right.amount ?? 0) - Number(left.amount ?? 0);
      return transactionSort === "newest" ? right.id - left.id : left.id - right.id;
    });

  return (
    <main className="app-shell" data-theme={theme}>
      <div className="main-panel">
        <header className="topbar">
          <a className="brand" href="#overview" aria-label="MeshPay overview">
            <span className="brand-mark">m<span>.</span></span>
            <span className="brand-copy"><strong>meshpay</strong><small>OFFLINE PAYMENT DEMO</small></span>
          </a>
          <nav className="top-navigation" aria-label="Main navigation">
            {[
              { id: "overview", label: "Overview", shortLabel: "Home", icon: "/icons/overview.svg" },
              { id: "mesh", label: "Mesh network", shortLabel: "Mesh", icon: "/icons/network.svg" },
              { id: "transactions", label: "Transactions", shortLabel: "History", icon: "/icons/history.svg" },
              { id: "accounts", label: "Accounts", shortLabel: "Accounts", icon: "/icons/accounts.svg" },
            ].map((item) => (
              <a
                className={`top-nav-link ${activeSection === item.id ? "is-active" : ""}`}
                href={`#${item.id}`}
                aria-current={activeSection === item.id ? "location" : undefined}
                key={item.id}
              >
                <Image src={item.icon} alt="" width={16} height={16} />
                <span className="nav-label-full">{item.label}</span>
                <span className="nav-label-short">{item.shortLabel}</span>
              </a>
            ))}
          </nav>
          <div className="topbar-right">
            <span className="live-label"><span className={`pulse-dot ${data ? "" : "offline-dot"}`} /> {data ? "CONNECTED" : "CONNECTING"}</span>
            <button
              className="icon-button theme-toggle"
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >{theme === "dark" ? "☼" : "◐"}</button>
            <button className="icon-button" type="button" onClick={() => void refreshDashboard()} aria-label="Refresh dashboard" title="Refresh dashboard">↻</button>
          </div>
        </header>

        <div className="content">
          <ErrorMessage message={error} />

          <section className="hero" id="overview">
            <div className="hero-copy">
              <p className="eyebrow"><span className="eyebrow-dot" /> OFFLINE PAYMENTS / INTERACTIVE DEMO</p>
              <h1>PAYMENTS<br /><span className="hero-second-line">WITHOUT</span><br /><em>A SIGNAL.</em></h1>
              <p className="hero-description">See how an encrypted payment packet travels between nearby devices and reaches the backend when a bridge reconnects.</p>
              <div className="hero-actions">
                <a className="button button-primary" href="#payment">Create a test payment <span>↗</span></a>
                <a className="hero-link" href="#mesh">View the relay route <span>↓</span></a>
              </div>
              <div className="hero-footnote"><span>SIMULATED DEVICE MESH</span><span>NO LIVE UPI OR BANK CONNECTION</span></div>
            </div>

            <div className="hero-art">
              <Image
                className="hero-photo"
                src="https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=1400&q=85"
                alt="Smartphone on a desk, representing the sender device in the payment demo"
                fill
                priority
                sizes="(max-width: 820px) 100vw, 46vw"
              />
              <div className="photo-overlay" />
              <div className="photo-topline"><span>THE OFFLINE SENDER</span><span>01 / DEVICE</span></div>
              <div className="photo-copy">
                <span className="photo-kicker">A PAYMENT STARTS HERE</span>
                <strong>One phone.<br />One encrypted<br />packet.</strong>
                <span className="photo-credit">Illustrative photo · Unsplash</span>
              </div>
              <div className="photo-icon">
                <Image src="/icons/smartphone.svg" alt="" width={22} height={22} />
                <span>SENDER NODE</span>
              </div>
              <div className="photo-status">
                <span><i /> {loading ? "CHECKING NETWORK" : `${onlineDevices} OF ${devices.length} DEVICES ONLINE`}</span>
                <strong>NO INTERNET REQUIRED TO CREATE THE PACKET</strong>
              </div>
            </div>
          </section>

          <div className="marquee" aria-hidden="true">
            <div className="marquee-track">
              <span>CREATE <b>→</b> RELAY <b>→</b> SYNC <b>→</b> SETTLE <b>✳</b> CREATE <b>→</b> RELAY <b>→</b> SYNC <b>→</b> SETTLE <b>✳</b></span>
              <span aria-hidden="true">CREATE <b>→</b> RELAY <b>→</b> SYNC <b>→</b> SETTLE <b>✳</b> CREATE <b>→</b> RELAY <b>→</b> SYNC <b>→</b> SETTLE <b>✳</b></span>
            </div>
          </div>

          <section className="metrics-strip" aria-label="Network statistics">
            <div className="metric-item"><span className="metric-index">01 / DEVICE AVAILABILITY</span><strong>{loading ? "—" : <>{onlineDevices}<small>/{devices.length}</small></>}</strong><span className="metric-caption">virtual devices currently online</span></div>
            <div className="metric-item"><span className="metric-index">02 / SETTLED</span><strong>{loading ? "—" : String(settledCount).padStart(2, "0")}</strong><span className="metric-caption">settled in the latest 20 records</span></div>
            <div className="metric-item"><span className="metric-index">03 / IN TRANSIT</span><strong>{loading ? "—" : String(pendingCount).padStart(2, "0")}</strong><span className="metric-caption">created, relayed or synced</span></div>
            <div className="metric-item metric-balance"><span className="metric-index">04 / ACCOUNT BALANCES</span><strong>{loading ? "—" : formatMoney(totalBalance)}</strong><span className="metric-caption">combined demo-account balance</span></div>
          </section>

          <section className="control-grid">
            <article className="panel mesh-panel" id="mesh">
              <div className="section-heading">
                <div><span className="section-number">01</span><div><p className="eyebrow">VIRTUAL DEVICE NETWORK</p><h2>Relay the packet.</h2></div></div>
                <span className="count-chip">{devices.length} NODES</span>
              </div>
              <p className="panel-description">Each round moves a packet one hop. Offline devices pause forwarding; bring them online to resume.</p>
              <div className="route-line" aria-label="Device route">
                {devices.map((device, index) => (
                  <div className="route-item" key={device.deviceId}>
                    <div className={`route-node ${!device.online ? "node-down" : device.hasInternet ? "node-bridge" : ""}`} title={device.deviceId}>
                      <Image src={device.hasInternet ? "/icons/bridge.svg" : "/icons/smartphone.svg"} alt="" width={14} height={14} />
                    </div>
                    {index < devices.length - 1 && <div className="route-connector" />}
                  </div>
                ))}
              </div>
              <div className="device-list">
                {loading && !data ? <div className="empty-state">Listening for the network…</div> : devices.map((device) => (
                  <article className={`device-row ${!device.online ? "device-row-down" : ""}`} key={device.deviceId}>
                    <div className={`device-avatar ${device.hasInternet ? "avatar-bridge" : ""}`}>
                      <Image src={device.hasInternet ? "/icons/bridge.svg" : "/icons/smartphone.svg"} alt="" width={17} height={17} />
                    </div>
                    <div className="device-main">
                      <div className="device-name"><strong>{device.deviceId}</strong>{device.hasInternet && <span className="bridge-tag">BRIDGE</span>}</div>
                      <small>Neighbors: {device.neighbors.length ? device.neighbors.join(", ") : "none"}{device.packetCount > 0 && ` · ${device.packetCount} packet(s)`}</small>
                      {device.packetIds.length > 0 && <div className="packet-list">{device.packetIds.map((packetId) => <code key={packetId}>{packetId}</code>)}</div>}
                    </div>
                    <div className="device-action">
                      <span className={`node-status ${device.online ? "is-online" : "is-offline"}`}><i />{device.online ? "LIVE" : "PAUSED"}</span>
                      <button type="button" className="text-button" disabled={Boolean(busyAction)} onClick={() => void toggleDevice(device)}>
                        {busyAction === device.deviceId ? "…" : device.online ? "Take offline" : "Bring online"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              <div className="mesh-actions">
                <button className="button button-secondary" type="button" disabled={Boolean(busyAction) || loading} onClick={() => void runGossip()}><span>⟳</span> {busyAction === "gossip" ? "Relaying…" : "Run one relay round"}</button>
                <button className="button button-primary" type="button" disabled={Boolean(busyAction) || loading} onClick={() => void flushBridges()}><span>↗</span> {busyAction === "flush" ? "Syncing…" : "Sync bridge packets"}</button>
                <button className="button button-quiet" type="button" disabled={Boolean(busyAction) || loading} onClick={() => void resetMesh()}>{busyAction === "reset" ? "Resetting…" : "Reset simulation"}</button>
              </div>
            </article>

            <article className="panel compose-panel" id="payment">
              <div className="compose-banner"><span>02 / CREATE A TEST PAYMENT</span><span className="secure-mark">⌑ ENCRYPTED</span></div>
              <h2>Create a<br /><em>payment.</em></h2>
              <p className="panel-description">The demo simulates the sender, encrypts the packet and places it on the mesh.</p>
              {data?.accounts.length ? (
                <div className="demo-cast">
                  <span className="demo-cast-title">THE PEOPLE IN THIS SIMULATION</span>
                  <div className="demo-cast-list">
                    {data.accounts.map((account, index) => (
                      <div className="demo-cast-person" key={account.vpa}>
                        <AccountAvatar name={account.holderName} src={accountAvatars[index % accountAvatars.length]} size={28} />
                        <span>{account.holderName}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              <form className="payment-form" onSubmit={(event) => void sendPayment(event)}>
                <label>FROM
                  <select name="senderVpa" defaultValue="alice@demo" required>
                    {(data?.accounts ?? []).map((account) => <option key={account.vpa} value={account.vpa}>{account.holderName} · {account.vpa}</option>)}
                    {!data?.accounts.length && <option value="alice@demo">Alice · alice@demo</option>}
                  </select>
                </label>
                <label>TO
                  <select name="receiverVpa" defaultValue="bob@demo" required>
                    {(data?.accounts ?? []).map((account) => <option key={account.vpa} value={account.vpa}>{account.holderName} · {account.vpa}</option>)}
                    {!data?.accounts.length && <option value="bob@demo">Bob · bob@demo</option>}
                  </select>
                </label>
                <div className="form-row">
                  <label>AMOUNT<div className="input-with-prefix"><span>₹</span><input name="amount" type="number" min="1" step="0.01" defaultValue="500" required /></div></label>
                  <label>DEMO PIN<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} defaultValue="1234" autoComplete="off" required /></label>
                </div>
                <div className="form-note"><span>✳</span> Demo only. No real money is moved.</div>
                <button className="button button-primary send-button" type="submit" disabled={Boolean(busyAction) || loading}>
                  {busyAction === "send" ? "Creating packet…" : "Create encrypted packet"}<span>↗</span>
                </button>
              </form>
              <div className="activity-box">
                <div className="activity-heading"><strong>Recent activity</strong><span>SESSION LOG</span></div>
                {activity.length ? <ul>{activity.slice(0, 4).map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul> : <p className="activity-empty">Payment and network actions will appear here.</p>}
              </div>
              <span className="compose-watermark">₹</span>
            </article>
          </section>

          <section className="ledger-section" id="transactions">
            <div className="ledger-heading">
              <div><p className="eyebrow">03 / PAYMENT RECORDS</p><h2>Transaction<br /><em>history.</em></h2><p className="section-description">Search the latest records, check delivery progress and inspect why a payment was rejected.</p></div>
              <span className="count-chip">LATEST {data?.transactions.length ?? 0}</span>
            </div>
            <div className="panel transactions-panel">
              <div className="history-toolbar">
                <label className="history-search">
                  <Image src="/icons/search.svg" alt="" width={15} height={15} />
                  <input
                    type="search"
                    value={transactionSearch}
                    onChange={(event) => setTransactionSearch(event.target.value)}
                    placeholder="Search ID, VPA or bridge"
                    aria-label="Search transaction history"
                  />
                </label>
                <label className="filter-control">
                  <span>Status</span>
                  <select value={transactionFilter} onChange={(event) => setTransactionFilter(event.target.value as TransactionFilter)} aria-label="Filter by transaction status">
                    <option value="ALL">All statuses</option>
                    <option value="CREATED">Created</option>
                    <option value="RELAYED">Relayed</option>
                    <option value="SYNCED">Synced</option>
                    <option value="SETTLED">Settled</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </label>
                <label className="filter-control sort-control">
                  <span>Sort</span>
                  <select value={transactionSort} onChange={(event) => setTransactionSort(event.target.value as typeof transactionSort)} aria-label="Sort transaction history">
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="amount">Highest amount</option>
                  </select>
                </label>
                {(transactionSearch || transactionFilter !== "ALL" || transactionSort !== "newest") && (
                  <button
                    className="clear-filters"
                    type="button"
                    onClick={() => {
                      setTransactionSearch("");
                      setTransactionFilter("ALL");
                      setTransactionSort("newest");
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="history-summary">
                <span>{visibleTransactions.length} shown <i /> {data?.transactions.length ?? 0} latest records</span>
                <span>Updates automatically every 5 seconds</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>REFERENCE</th><th>PAYMENT ROUTE</th><th>AMOUNT</th><th>STATUS</th><th>CREATED</th><th>HOPS</th><th><span className="visually-hidden">Details</span></th></tr></thead>
                  <tbody>
                    {visibleTransactions.length ? visibleTransactions.map((transaction) => (
                      <Fragment key={transaction.id}>
                        <tr className="transaction-row" key={`transaction-${transaction.id}`}>
                          <td><strong className="transaction-id">TX-{String(transaction.id).padStart(4, "0")}</strong><small>{transaction.bridgeNodeId || "MESH PAYMENT"}</small></td>
                          <td><span className="route-text">{transaction.senderVpa || "—"} <span>↗</span> {transaction.receiverVpa || "—"}</span></td>
                          <td className="amount-cell">{formatMoney(transaction.amount)}</td>
                          <td><span className={statusClass(transaction.status)}><i />{transaction.status.replaceAll("_", " ")}</span></td>
                          <td>{formatDate(transaction.createdAt)}</td>
                          <td>{transaction.hopCount}</td>
                          <td>
                            <button
                              className="detail-toggle"
                              type="button"
                              aria-expanded={expandedTransactionId === transaction.id}
                              aria-label={`${expandedTransactionId === transaction.id ? "Hide" : "View"} details for transaction ${transaction.id}`}
                              onClick={() => setExpandedTransactionId(expandedTransactionId === transaction.id ? null : transaction.id)}
                            >
                              {expandedTransactionId === transaction.id ? "−" : "+"}
                            </button>
                          </td>
                        </tr>
                        {expandedTransactionId === transaction.id && (
                          <tr className="transaction-detail-row" key={`details-${transaction.id}`}>
                            <td colSpan={7}>
                              <div className="transaction-details">
                                <div className="lifecycle">
                                  <span className="detail-kicker">PAYMENT LIFECYCLE</span>
                                  <ol>
                                    {getTransactionTimeline(transaction).map((stage) => (
                                      <li className={`${stage.complete ? "is-complete" : ""} ${stage.failed ? "is-failed" : ""}`} key={stage.label}>
                                        <span className="lifecycle-marker" />
                                        <strong>{stage.label}</strong>
                                        <small>{formatDate(stage.timestamp)}</small>
                                      </li>
                                    ))}
                                  </ol>
                                </div>
                                <div className="transaction-metadata">
                                  <span className="detail-kicker">ROUTE DETAILS</span>
                                  <p><span>Bridge node</span><strong>{transaction.bridgeNodeId || "Not assigned"}</strong></p>
                                  <p><span>Relay hops</span><strong>{transaction.hopCount}</strong></p>
                                  {transaction.rejectionReason && <p className="rejection-detail"><span>Rejection reason</span><strong>{transaction.rejectionReason}</strong></p>}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )) : <tr><td colSpan={7} className="table-empty">{loading ? "Loading transaction history…" : data?.transactions.length ? "No transactions match these filters." : "No transactions yet. Create a test payment to begin."}</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <section className="accounts-section" id="accounts">
            <div className="accounts-heading">
              <div><p className="eyebrow">04 / DEMO ACCOUNTS</p><h2>Account<br />balances.</h2><p className="section-description">A clear view of the sample ledger. These are not live bank balances or available funds.</p></div>
              <span className="count-chip">{data?.accounts.length ?? 0} ACCOUNTS</span>
            </div>
            <div className="accounts-content">
              <div className="balance-summary">
                <div><span className="detail-kicker">COMBINED DEMO LEDGER BALANCE</span><strong>{loading ? "—" : formatMoney(totalBalance)}</strong></div>
                <span>Sum across {data?.accounts.length ?? 0} sample accounts · no real funds</span>
              </div>
              <div className="account-grid">
                {sortedAccounts.map((account, index) => {
                  const balance = Number(account.balance);
                  const share = totalBalance > 0 && Number.isFinite(balance)
                    ? Math.min(100, Math.max(0, Math.round((balance / totalBalance) * 100)))
                    : 0;
                  const accountPosition = data?.accounts.findIndex(({ vpa }) => vpa === account.vpa) ?? index;
                  const avatar = accountAvatars[Math.max(0, accountPosition) % accountAvatars.length];
                  return (
                    <article className={`account-card account-card-${index % 3}`} key={account.vpa}>
                      <div className="account-card-heading">
                        <AccountAvatar name={account.holderName} src={avatar} />
                        <div><strong>{account.holderName}</strong><small>{account.vpa}</small></div>
                        <span className="account-index">{String(index + 1).padStart(2, "0")}</span>
                      </div>
                      <span className="account-balance-label">DEMO LEDGER BALANCE</span>
                      <strong className="account-balance">{formatMoney(account.balance)}</strong>
                      <div className="balance-bar" role="progressbar" aria-label={`${account.holderName} share of demo account balances`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
                        <span style={{ width: `${share}%` }} />
                      </div>
                      <span className="balance-share">{share}% of combined demo balance</span>
                    </article>
                  );
                })}
                {!data?.accounts.length && <div className="empty-state">{loading ? "Loading accounts…" : "No demo accounts found."}</div>}
              </div>
            </div>
          </section>

          <footer className="footer"><span>Simulation only · No live UPI or bank connection · No real funds transferred</span><a href="#overview">Back to top ↑</a></footer>
        </div>
      </div>
    </main>
  );
}

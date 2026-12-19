# NotebookLM Prompts — IPSec VPN

Copy-paste prompts for NotebookLM Studio. Do not upload this file to NotebookLM.

**How to use**

1. Upload **`01-background.md`** as the main source. For prompts marked *+ labs*, also upload `04-examples.md`.
2. NotebookLM cannot select part of a source, so each prompt names the sections (§) to focus on. Paste it into the output's **Customize** box in Studio and pick the settings shown.
3. Option names follow NotebookLM's current Studio; if a menu looks different, pick the closest match.

**Shared audience line** (included in every prompt): an engineer with past networking and security experience who is refreshing IPsec for a new role in network security and SSE.

---

## Part 1 — Foundations: why IPsec, refresher, crypto, architecture, SAs (§1–§5)

### Video Overview
Settings: **Explainer**, style **Whiteboard**.
```
Audience: an engineer with past networking and security experience who is refreshing IPsec for a new role in network security and SSE.
Focus only on sections 1–5 of the source. Explain where IPsec is used today, then refresh the IPv4 header fields that matter (protocol numbers 50 and 51, mutable fields), the ports IPsec uses (UDP 500 and 4500), and the security services IPsec provides. Explain symmetric encryption, HMAC, AEAD, Diffie-Hellman groups, signatures, perfect forward secrecy and hybrid post-quantum key exchange in plain terms.
Then the architecture: the SPD, SAD and PAD, and how outbound and inbound packets are processed. Finish with security associations: one-way, identified by the SPI chosen by the receiver, IKE SA versus CHILD SA.
Draw the outbound and inbound packet flow through the SPD and SAD as a diagram. Stay strictly within the source.
```

### Audio Overview
Settings: **Deep Dive**, **Default** length.
```
Two hosts refresh IPsec fundamentals for an experienced engineer coming back to the topic. Use only sections 1–5. Cover why IPsec still dominates site-to-site and SSE site tunnels, the protocol numbers and ports, the cryptographic building blocks including PFS and ML-KEM hybrids, the three databases, and security associations. Use one running example: two offices, 10.1.0.0/24 and 10.2.0.0/24, connected over the internet. Stay strictly within the source.
```

### Slide deck
Settings: **Presenter slides**, **Short**.
```
10 slides on sections 1–5: where IPsec is used, IPv4 header refresher, ports and protocols, security services, crypto building blocks, PFS, post-quantum hybrids, SPD/SAD/PAD, packet processing flow, SAs and SPIs. One idea per slide, details in speaker notes. Stay within the source.
```

---

## Part 2 — ESP, AH, transport and tunnel mode (§6–§8)

### Video Overview
Settings: **Explainer**, style **Classic**.
```
Audience: an engineer with past networking and security experience who is refreshing IPsec for a new role in network security and SSE.
Focus only on sections 6–8. Walk through the ESP packet format field by field (SPI, sequence number, IV, payload, padding, pad length, next header, ICV) and show which parts are encrypted and which are authenticated. Explain anti-replay and extended sequence numbers. Then AH: its header, what its integrity check covers including the outer IP addresses, and why that makes AH incompatible with NAT. Compare ESP and AH in a table.
Then transport mode versus tunnel mode with packet diagrams for each, when to use which, and the four combinations of ESP/AH with transport/tunnel. Stay strictly within the source.
```

### Audio Overview
Settings: **Debate**, **Default** length.
```
Two hosts debate design choices from sections 6–8: ESP versus AH, transport versus tunnel mode, ESP-NULL versus AH when only integrity is needed, and whether AH still has a place. For each, one host argues one side and the other responds, then they agree on the source's recommendation. Stay strictly within the source.
```

### Slide deck
Settings: **Presenter slides**, **Default**.
```
10 slides on sections 6–8: ESP header diagram, encrypted vs authenticated parts, ESP algorithms, anti-replay window, AH header diagram, what AH protects and NAT, ESP vs AH table, transport mode diagram, tunnel mode diagram, choosing a mode. Stay within the source.
```

---

## Part 3 — IKEv2, IKEv1 and NAT traversal (§9–§11)

### Video Overview
Settings: **Explainer**, style **Whiteboard**.
```
Audience: an engineer with past networking and security experience who is refreshing IPsec for a new role in network security and SSE.
Focus only on sections 9–11. Explain IKEv2's four exchanges, then walk through IKE_SA_INIT and IKE_AUTH message by message: payloads, the INVALID_KE_PAYLOAD retry, key derivation (SKEYSEED and the SK keys), authentication methods (PSK, certificates, EAP), and the first CHILD SA. Explain CREATE_CHILD_SA for rekeying and how PFS adds a new key exchange. Cover dead peer detection, the error notifications and what each usually means, cookies and MOBIKE.
Then NAT traversal: NAT detection payloads, the move to UDP 4500, UDP encapsulation of ESP, the non-ESP marker and keepalives.
Then IKEv1: Main Mode, Aggressive Mode and Quick Mode, why Aggressive Mode with a pre-shared key is unsafe, and the IKEv1 versus IKEv2 comparison table.
Use a sequence diagram for the IKEv2 exchanges. Stay strictly within the source.
```

### Audio Overview
Settings: **Deep Dive**, **Longer**.
```
Two hosts follow one IKEv2 negotiation between two gateways from the first packet to a rekey, using sections 9–11. Name every payload as it is sent and explain why it is there. Then replay the same tunnel with IKEv1 Main Mode and Aggressive Mode and compare. Then put one gateway behind a NAT and explain what changes. End with how to read the common error notifications when a tunnel fails. Stay strictly within the source.
```

### Slide deck
Settings: **Presenter slides**, **Default**.
```
12 slides on sections 9–11: IKE's job, IKEv2 exchanges, IKE_SA_INIT payloads, key derivation, IKE_AUTH payloads, authentication methods, CREATE_CHILD_SA and PFS, DPD and error notifications, NAT-T detection and UDP 4500, IKEv1 Main Mode, Aggressive Mode risks, IKEv1 vs IKEv2 table. Stay within the source.
```

---

## Part 4 — Designs and operations: selectors, route-based VPNs, MTU, topologies, SSE, troubleshooting (§12–§18) *+ labs*

### Video Overview
Settings: **Explainer**, style **Classic**.
```
Audience: an engineer with past networking and security experience who is refreshing IPsec for a new role in network security and SSE.
Focus on sections 12–18 of 01-background.md; use 04-examples.md only for concrete illustrations. Explain traffic selectors and narrowing, then policy-based versus route-based VPNs with XFRM interfaces and BGP, using the comparison table. Explain IPsec overhead, MTU problems, PMTU black holes and MSS clamping. Present site-to-site topologies and remote access with virtual IPs and split tunnelling, and compare IPsec with TLS VPNs and WireGuard.
Then show how IPsec site tunnels connect branches and SD-WAN appliances to SSE points of presence, mapping each design element to an IPsec concept. Finish with the troubleshooting method from the bottom up and the best practices list. Stay strictly within the sources.
```

### Audio Overview
Settings: **Critique**, **Longer**.
```
Two hosts review a fictional company's VPN setup against sections 12–18: policy-based tunnels with dozens of subnet pairs, IKEv1 Aggressive Mode with a short PSK, AH used for "extra security", no MSS clamping and ICMP blocked, a single tunnel to one SSE point of presence, and 3DES still enabled. For each problem, explain the impact and the source's recommended fix. Stay strictly within the sources.
```

### Slide deck
Settings: **Presenter slides**, **Default**.
```
12 slides: traffic selectors, policy-based VPN, route-based VPN, comparison table, overhead breakdown, PMTU black hole and MSS clamping, site-to-site topologies, remote access, IPsec vs TLS VPN vs WireGuard, IPsec in SSE site connectivity, troubleshooting ladder, best practices. Stay within the sources.
```

---

## Course-wide outputs

### Audio Overview — tailored to an SSE DevOps team manager
Settings: **Deep Dive**, **Longer**.
```
Audience: a DevOps team manager joining an SSE vendor's cloud platform organization. He has past networking experience but has not worked with IPsec for a while. Use 01-background.md. Part 1 (25%): a fast refresher of ESP, AH, SAs, transport and tunnel mode. Part 2 (35%): IKEv2 and NAT traversal at packet level, since customer branch tunnels sit behind NAT. Part 3 (40%): what operating IPsec tunnel termination at scale involves: route-based tunnels to two points of presence, failover, MTU and MSS issues reported as "some sites do not load", proposal mismatches with customer equipment, monitoring and capacity. End with 10 questions he should ask his new team about their tunnel infrastructure. Skip basic cloud explanations. Stay strictly within the source.
```

### Quiz
Settings: **More** questions, **Hard**.
```
Create a quiz from 01-background.md for an engineer refreshing IPsec. Mix factual questions (protocol numbers, ports, header fields, exchange names) with "what happens if…" scenarios: AH through NAT, a DH group mismatch, wrong identity, subnet mismatch, ICMP blocked on a gateway, Aggressive Mode with a PSK, a branch behind carrier NAT, adding a subnet to a policy-based VPN. Each explanation should name the concept from the source.
```

### Flashcards
Settings: **More** cards, **Medium**.
```
Flashcards from the glossary (section 19) and key facts (section 20) of 01-background.md, plus one card for each row of the ESP vs AH, IKEv1 vs IKEv2, and policy-based vs route-based tables. Front: a term or short scenario. Back: one-sentence answer.
```

### Mind map
```
Build the mind map around "IPSec VPN" following the course structure, with these branches in order: Why IPsec (where it is used), Refresher (IPv4 header, ports), Cryptography (encryption, HMAC, AEAD, DH, signatures, PFS, ML-KEM), Architecture (SPD, SAD, PAD), Security associations (SPI, IKE SA vs CHILD SA, lifetimes), ESP (format, algorithms, anti-replay), AH (format, coverage, NAT), Modes (transport, tunnel, combinations), IKEv2 (exchanges, payloads, keys, authentication, rekey, DPD, errors, MOBIKE), NAT traversal, IKEv1 (Main, Aggressive, Quick Mode), Designs (traffic selectors, policy-based, route-based, MTU/MSS, topologies, remote access), IPsec in SSE, Troubleshooting, Best practices. Keep labels short and at most three levels deep. Use only terms from the source.
```

### Infographic
Settings: **Portrait**, **Detailed**.
```
One-page infographic "An IPsec tunnel from first packet to encrypted traffic": IKE_SA_INIT and IKE_AUTH as a sequence, the resulting pair of SAs with SPIs, an ESP tunnel-mode packet with encrypted and authenticated parts marked, and callouts for NAT-T (UDP 4500), PFS on rekey, and MSS clamping. Stay within 01-background.md.
```

### Reports
- **Study guide** — "Study guide for 01-background.md: short-answer questions per section, two essay questions (designing redundant SSE site tunnels; troubleshooting a tunnel that is up but passes no traffic), and a glossary."
- **Briefing doc** — "Briefing for a network security lead on IPsec in 2026: recommended protocol and algorithm choices, what to retire (IKEv1, AH, 3DES, SHA-1), post-quantum readiness, route-based designs and operational pitfalls. Stay within the source."
- **Cheat sheet** (custom report) — "One-page IPsec cheat sheet: protocol numbers and ports, ESP and AH header fields, IKEv2 exchanges and payloads, error notifications and their usual causes, overhead numbers, and strongSwan swanctl commands for status and troubleshooting."

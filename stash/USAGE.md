# Stash

推荐使用主配置 `NetworkRules.yaml`（国内直连、其余流量走 `PROXY`）：

- `NetworkRules.yaml`：不含任何私有节点，`PROXY` 策略组启用 `include-all: true`。可直接订阅后通过本地覆写注入 `proxies` / `proxy-providers` 与私有分流规则（覆写规则会插在主配置之前，不会被国内直连截胡），也可以复制到本地直接填入节点。
- 路由顺序为：广告拦截 → 局域网直连 → 国内域名直连 → 国内 IP 直连（`RULE-SET,geoip-cn,DIRECT,no-resolve`，仅匹配裸 IP，不为未收录域名触发本地 DNS）→ `MATCH,PROXY`。
- DNS 使用阿里（`https://223.5.5.5/dns-query`）与腾讯（`https://1.12.12.12/dns-query`）IP 型 DoH，启用 Fake IP 并关闭 IPv6，不配置明文 DNS 或系统 DNS 回退。

如果继续使用已有主配置，也可以改用以下两个覆写文件之一（二选一，不要与 `NetworkRules.yaml` 重复启用）：

- `NetworkRules.stoverride`：仅广告拦截，国内分流由主配置负责。
- `NetworkRules-ChinaDirect.stoverride`：广告拦截、国内域名和国内 IP 直连；其余流量沿用主配置的最终策略。Stash 会把覆写规则插到主配置规则前面，且国内 IP 规则会触发 DNS 解析；若主配置有优先走特定节点的私有规则，应改用 `NetworkRules.yaml` 主配置。

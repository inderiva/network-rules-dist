import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  countRuleEntries,
  readJson,
  rootDir,
  validateCountSafety,
  validateRuleSetSafety
} from '../scripts/lib.mjs';

test('public custom source contains no product-specific overrides', async () => {
  const source = await readJson(resolve(rootDir, 'src/rules.json'));
  for (const group of Object.values(source.groups)) {
    for (const values of Object.values(group)) assert.deepEqual(values, []);
  }
});

test('ads are evaluated before China direct rules outside the safe Shadowrocket module', async () => {
  const route = await readJson(resolve(rootDir, 'sing-box/route.local.fragment.json'));
  const names = route.route.rules.map((rule) => rule.rule_set).filter(Boolean);
  assert.ok(names.indexOf('geosite-category-ads-all') < names.indexOf('geosite-cn'));
});

test('a scalar source regex is counted and emitted as one complete rule', async () => {
  assert.equal(countRuleEntries({ rules: [{ domain_regex: '^example\\.com$' }] }), 1);
  const provider = await readFile(resolve(rootDir, 'stash/rules/geosite-category-ads-all-classical.yaml'), 'utf8');
  const regexRules = provider.split('\n').filter((line) => line.includes('DOMAIN-REGEX,'));
  assert.equal(regexRules.length, 1);
  assert.match(regexRules[0], /\^speed\\\.\(coe\|open\)/);
  assert.notEqual(regexRules[0], "  - 'DOMAIN-REGEX,.'");
});

test('remote sing-box rules use stable public URLs', async () => {
  const route = await readJson(resolve(rootDir, 'sing-box/route.remote.fragment.json'));
  assert.ok(route.route.rule_set.every((ruleSet) => ruleSet.type === 'remote'));
  assert.ok(route.route.rule_set.every((ruleSet) => ruleSet.url.startsWith('https://raw.githubusercontent.com/inderiva/network-rules-dist/release/')));
});

test('Shadowrocket module is a self-contained advertising-only module', async () => {
  const module = await readFile(resolve(rootDir, 'shadowrocket/NetworkRules.sgmodule'), 'utf8');
  assert.doesNotMatch(module, /^DOMAIN-REGEX,/m);
  assert.doesNotMatch(module, /^(DOMAIN-SET|RULE-SET),/m);
  assert.match(module, /省略 \d+ 条 Shadowrocket 不兼容的 DOMAIN-REGEX/);
  assert.match(module, /^DOMAIN,p3-ad-sign\.byteimg\.com,REJECT$/m);
  assert.match(module, /^DOMAIN-SUFFIX,doubleclick\.net,REJECT$/m);
  assert.ok(Buffer.byteLength(module) < 100000);
});

test('default Shadowrocket module never overrides the existing routing policy', async () => {
  const module = await readFile(resolve(rootDir, 'shadowrocket/NetworkRules.sgmodule'), 'utf8');
  assert.doesNotMatch(module, /,DIRECT(?:,|$)/m);
  assert.doesNotMatch(module, /^(DOMAIN-SET|RULE-SET),/m);
  assert.doesNotMatch(module, /geosite-cn|geoip-cn/);
  for (const line of module.split('\n').filter((value) => /^(DOMAIN|DOMAIN-SUFFIX|DOMAIN-KEYWORD|IP-CIDR|IP-CIDR6),/.test(value))) {
    assert.match(line, /,REJECT$/);
  }
});

test('Shadowrocket main config routes China domains and direct IPs without IP-triggered local DNS', async () => {
  const config = await readFile(resolve(rootDir, 'shadowrocket/NetworkRules.conf'), 'utf8');
  const ads = config.indexOf('/geosite-category-ads-all-domain.list,REJECT');
  const cn = config.indexOf('/geosite-cn-domain.list,DIRECT');
  const geoip = config.indexOf('GEOIP,CN,DIRECT,no-resolve');
  const final = config.indexOf('FINAL,PROXY,dns-failed');
  assert.ok(ads >= 0 && ads < cn && cn < geoip && geoip < final);
  assert.doesNotMatch(config, /linkedin\.com|licdn\.(?:com|cn)/i);
  assert.doesNotMatch(config, /^RULE-SET,.*geoip-cn\.list,DIRECT/m);
  assert.doesNotMatch(config, /^GEOIP,CN,DIRECT$/m);
  assert.equal((config.match(/^FINAL,/gm) ?? []).length, 1);
  assert.doesNotMatch(config, /FINAL,DIRECT/);
  assert.match(config, /^dns-server = https:\/\/223\.5\.5\.5\/dns-query$/m);
  assert.match(config, /^fallback-dns-server = https:\/\/1\.12\.12\.12\/dns-query$/m);
  assert.doesNotMatch(config, /^(?:dns-server|fallback-dns-server) = (?:system|(?:\d{1,3}\.){3}\d{1,3})/m);
  assert.match(config, /^block-quic = all-proxy$/m);
});

test('public Shadowrocket main config contains no private environment details', async () => {
  const config = await readFile(resolve(rootDir, 'shadowrocket/NetworkRules.conf'), 'utf8');
  assert.doesNotMatch(config, /192\.168\.0\.\d{1,3}(?!\/)|\.(?:internal|local|test)\./i);
});

test('Shadowrocket providers use native domain-set and rule-set formats', async () => {
  const ads = await readFile(resolve(rootDir, 'shadowrocket/rules/geosite-category-ads-all-domain.list'), 'utf8');
  const cn = await readFile(resolve(rootDir, 'shadowrocket/rules/geosite-cn-domain.list'), 'utf8');
  const ip = await readFile(resolve(rootDir, 'shadowrocket/rules/geoip-cn.list'), 'utf8');
  assert.match(ads, /^p3-ad-sign\.byteimg\.com$/m);
  assert.match(cn, /^p3-ad-sign\.byteimg\.com$/m);
  assert.match(cn, /^\.cn$/m);
  assert.match(cn, /^\.alibaba$/m);
  assert.doesNotMatch(cn, /^\.\./m);
  const stash = await readFile(resolve(rootDir, 'stash/rules/geosite-cn-domain.yaml'), 'utf8');
  assert.match(stash, /^  - '\+\.alibaba'$/m);
  assert.doesNotMatch(stash, /'\+\.\./);
  assert.match(ip, /^IP-CIDR,[\d./]+$/m);
  assert.match(ip, /^IP-CIDR6,[\da-f:/]+$/m);
  assert.doesNotMatch(ip, /no-resolve/);
  assert.doesNotMatch(ads, /,REJECT$/m);
  assert.doesNotMatch(cn, /,DIRECT$/m);
});

test('public README stays empty and generated metadata remains neutral', async () => {
  const readme = await readFile(resolve(rootDir, 'README.md'), 'utf8');
  const config = await readFile(resolve(rootDir, 'shadowrocket/NetworkRules.conf'), 'utf8');
  const module = await readFile(resolve(rootDir, 'shadowrocket/NetworkRules.sgmodule'), 'utf8');
  const stashConfig = await readFile(resolve(rootDir, 'stash/NetworkRules.yaml'), 'utf8');
  const override = await readFile(resolve(rootDir, 'stash/NetworkRules.stoverride'), 'utf8');
  assert.equal(readme, '');
  assert.match(module, /#!desc=仅添加广告拒绝规则，不修改直连、代理或最终策略/);
  assert.match(config, /Public rules only; nodes remain managed by Shadowrocket/);
  assert.match(stashConfig, /Public rules only; add proxies or proxy-providers locally or via an override/);
  assert.match(override, /desc: '仅添加广告拦截，不修改直连、代理或最终策略'/);
});

test('automated updates report exact validation and publish current main', async () => {
  const updateWorkflow = await readFile(resolve(rootDir, '.github/workflows/update.yml'), 'utf8');
  const validateWorkflow = await readFile(resolve(rootDir, '.github/workflows/validate.yml'), 'utf8');
  assert.match(updateWorkflow, /actions: write/);
  assert.match(updateWorkflow, /statuses: write/);
  assert.match(updateWorkflow, /gh workflow run validate\.yml --ref "\$branch"/);
  assert.match(updateWorkflow, /--json databaseId,headSha/);
  assert.match(updateWorkflow, /select\(\.headSha == \\"\$head_sha\\"\)/);
  assert.match(updateWorkflow, /--event workflow_dispatch/);
  assert.match(updateWorkflow, /gh run watch "\$run_id" --exit-status/);
  assert.match(updateWorkflow, /gh pr merge "\$pr_number" --squash --delete-branch/);
  const validation = updateWorkflow.indexOf('gh run watch "$run_id" --exit-status');
  const status = updateWorkflow.indexOf('"repos/$GITHUB_REPOSITORY/statuses/$head_sha"');
  const merge = updateWorkflow.indexOf('gh pr merge "$pr_number" --squash --delete-branch');
  const publication = updateWorkflow.indexOf('gh workflow run publish.yml --ref main');
  const publicationWatch = updateWorkflow.indexOf('gh run watch "$publish_run_id" --exit-status');
  assert.ok(validation >= 0 && validation < status && status < merge);
  assert.ok(merge < publication && publication < publicationWatch);
  assert.match(updateWorkflow, /git\/ref\/heads\/main/);
  assert.match(updateWorkflow, /published_sha.*!=.*main_sha/);
  assert.doesNotMatch(validateWorkflow, /gh pr checks|merge-automated-update/);
});

test('Stash default override is advertising-only and uses a fresh cache namespace', async () => {
  const override = await readFile(resolve(rootDir, 'stash/NetworkRules.stoverride'), 'utf8');
  const rules = override.split('\n').filter((line) => line.trimStart().startsWith('- RULE-SET,'));
  assert.ok(rules.length > 0);
  assert.ok(rules.every((line) => /geosite-category-ads-all-.*?,REJECT$/.test(line)));
  assert.doesNotMatch(override, /geosite-cn|geoip-cn|,DIRECT$|,PROXY$/m);
  assert.match(override, /path: \.\/rules\/network-rules-dist-v2\//);
  assert.match(override, /\/network-rules-dist\/release\/stash\/rules\//);
});

test('Stash main config routes China domains and direct IPs without IP-triggered local DNS', async () => {
  const config = await readFile(resolve(rootDir, 'stash/NetworkRules.yaml'), 'utf8');
  const adsDomain = config.indexOf('- RULE-SET,geosite-category-ads-all-domain,REJECT');
  const adsClassical = config.indexOf('- RULE-SET,geosite-category-ads-all-classical,REJECT');
  const lan = config.indexOf('- IP-CIDR,10.0.0.0/8,DIRECT,no-resolve');
  const cnDomain = config.indexOf('- RULE-SET,geosite-cn-domain,DIRECT');
  const cnClassical = config.indexOf('- RULE-SET,geosite-cn-classical,DIRECT');
  const geoip = config.indexOf('- RULE-SET,geoip-cn,DIRECT,no-resolve');
  const final = config.indexOf('- MATCH,PROXY');
  assert.ok(adsDomain >= 0 && adsDomain < adsClassical && adsClassical < lan && lan < cnDomain && cnDomain < cnClassical && cnClassical < geoip && geoip < final);
  assert.doesNotMatch(config, /^\s*-\s*RULE-SET,geoip-cn,DIRECT$/m);
  assert.doesNotMatch(config, /^\s*-\s*GEOIP,CN,DIRECT$/m);
  assert.equal((config.match(/^\s*-\s*MATCH,/gm) ?? []).length, 1);
  assert.doesNotMatch(config, /^\s*-\s*MATCH,DIRECT$/m);
  assert.match(config, /^proxies:\s*\[\]$/m);
  assert.match(config, /^\s*-\s*name:\s*PROXY\n\s+type:\s*select\n\s+include-all:\s*true$/m);
  assert.match(config, /^\s*-\s*https:\/\/223\.5\.5\.5\/dns-query$/m);
  assert.match(config, /^\s*-\s*https:\/\/1\.12\.12\.12\/dns-query$/m);
  assert.doesNotMatch(config, /^\s*-\s*(?:system|(?:\d{1,3}\.){3}\d{1,3})$/m);
  assert.match(config, /path: \.\/rules\/network-rules-dist-v2\//);
  assert.match(config, /\/network-rules-dist\/release\/stash\/rules\//);
});

test('public Stash main config contains no private environment details', async () => {
  const config = await readFile(resolve(rootDir, 'stash/NetworkRules.yaml'), 'utf8');
  assert.doesNotMatch(config, /192\.168\.0\.\d{1,3}(?!\/)|\.(?:internal|local|test)\./i);
});

test('sing-box fragments do not replace unrelated host policy', async () => {
  const route = await readJson(resolve(rootDir, 'sing-box/route.remote.fragment.json'));
  const dns = await readJson(resolve(rootDir, 'sing-box/dns.fragment.json'));
  assert.equal('final' in route.route, false);
  assert.equal('auto_detect_interface' in route.route, false);
  assert.equal(route.route.rules.some((rule) => rule.ip_is_private === true), false);
  assert.equal(route.route.rule_set.some((ruleSet) => 'download_detour' in ruleSet), false);
  assert.equal('final' in dns.dns, false);
  assert.equal('strategy' in dns.dns, false);
});

test('Stash China Direct override puts ads before China rules and preserves the final policy', async () => {
  const override = await readFile(resolve(rootDir, 'stash/NetworkRules-ChinaDirect.stoverride'), 'utf8');
  const rules = override.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('- RULE-SET,'));
  assert.deepEqual(rules, [
    '- RULE-SET,geosite-category-ads-all-domain,REJECT',
    '- RULE-SET,geosite-category-ads-all-classical,REJECT',
    '- RULE-SET,geosite-cn-domain,DIRECT',
    '- RULE-SET,geosite-cn-classical,DIRECT',
    '- RULE-SET,geoip-cn,DIRECT'
  ]);
  assert.doesNotMatch(override, /no-resolve|\bMATCH,|\bFINAL,/);
});

test('upstream safety guard rejects broad or suddenly changed data', () => {
  const base = {
    allowedFields: ['domain_suffix'],
    minimumEntries: 1,
    maximumEntries: 10,
    maximumChangeRatio: 0.25,
    rejectSingleLabelSuffix: true
  };
  assert.throws(() => validateRuleSetSafety(
    { rules: [{ domain_suffix: 'com' }] },
    { ...base, tag: 'ads' }
  ), /高风险顶级后缀/);
  assert.throws(() => validateRuleSetSafety(
    { rules: [{ domain_regex: '^.*' }] },
    { ...base, tag: 'ads', allowedFields: ['domain_regex'], rejectUniversalRegex: true }
  ), /疑似全匹配正则/);
  assert.throws(() => validateRuleSetSafety(
    { rules: [{ domain_suffix: ['a.example', 'b.example'] }] },
    { ...base, tag: 'ads', previousEntries: 1 }
  ), /超过安全阈值/);
  assert.throws(() => validateRuleSetSafety(
    { rules: [{ ip_cidr: '0.0.0.0\/0' }] },
    { ...base, tag: 'geoip', allowedFields: ['ip_cidr'], rejectSingleLabelSuffix: false }
  ), /全网 CIDR/);
});

test('geoip family safety accepts the trusted-transit update and rejects unsafe counts', async () => {
  const geoip = (await readJson(resolve(rootDir, 'src/upstreams.json'))).rule_sets.geoip_cn;
  const options = {
    tag: 'geoip-cn IPv6',
    minimum: geoip.minimum_ipv6,
    maximum: geoip.maximum_ipv6,
    previous: 1606,
    maximumChangeRatio: geoip.maximum_change_ratio
  };
  assert.equal(validateCountSafety(1234, options), 1234);
  assert.throws(() => validateCountSafety(999, options), /超出安全范围/);
  assert.throws(() => validateCountSafety(geoip.maximum_ipv6 + 1, options), /超出安全范围/);
  assert.throws(() => validateCountSafety(1200, options), /相对上次变化/);
});

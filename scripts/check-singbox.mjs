#!/usr/bin/env node
/**
 * 用真实的 sing-box 内核校验实际订阅与本项目各协议的渲染结果。
 * 运行：npm run check:singbox（或直接 node scripts/check-singbox.mjs）
 *
 * 默认使用项目根目录的 sing-box.exe / sing-box；也可用环境变量 SING_BOX_BIN 指定。
 * 本脚本只做内核级格式校验；节点当前是否在线需另行测活。
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderSingbox } from "../render.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const binary = process.env.SING_BOX_BIN || path.join(ROOT, process.platform === "win32" ? "sing-box.exe" : "sing-box");
if (!existsSync(binary)) {
	console.error(`找不到 sing-box 内核：${binary}。请放到项目根目录，或用 SING_BOX_BIN 指定路径。`);
	process.exit(2);
}

function run(args) {
	const result = spawnSync(binary, args, { cwd: ROOT, encoding: "utf8", timeout: 20000, windowsHide: true });
	if (result.error) throw result.error;
	return result;
}

const version = run(["version"]).stdout.split(/\r?\n/)[0] || "sing-box";
console.log(`内核：${version}`);

let failed = 0;
const actual = path.join(ROOT, "outputs", "singbox.json");
const actualResult = run(["check", "--disable-color", "-c", actual]);
if (actualResult.status === 0) {
	const count = JSON.parse(readFileSync(actual, "utf8")).outbounds.length;
	console.log(`  PASS  outputs/singbox.json（${count} 个出站）`);
} else {
	failed += 1;
	console.error("  FAIL  outputs/singbox.json\n" + (actualResult.stderr || actualResult.stdout));
}

// 每种协议取官方文档规定的核心字段，覆盖项目当前会渲染的全部出站类型。
const samples = [
	{
		type: "hysteria", server: "example.com", port: 443, name: "hysteria",
		protocol: "udp", "auth-str": "secret", up: "11 Mbps", down: "55 Mbps", sni: "bing.com",
		alpn: ["h3"], "skip-cert-verify": true,
	},
	{
		type: "hysteria2", server: "example.com", port: 443, name: "hysteria2",
		password: "secret", sni: "bing.com", alpn: ["h3"], "skip-cert-verify": true,
		obfs: "salamander", "obfs-password": "obfs-secret",
	},
	{
		type: "vless", server: "example.com", port: 443, uuid: "a289c660-1b12-432b-a06c-c2ae469272b0", name: "vless-reality",
		network: "tcp", tls: true, servername: "www.yahoo.com", "client-fingerprint": "chrome",
		"reality-opts": { "public-key": "tQeEamJmYVUUfjRLX7ETvMnPj4DrHzRhR5TI684oYgg", "short-id": "21569dd6" },
	},
	{
		type: "vless", server: "example.com", port: 443, uuid: "a289c660-1b12-432b-a06c-c2ae469272b0", name: "vless-ws",
		network: "ws", tls: true, servername: "ws.example.com", "client-fingerprint": "chrome",
		"ws-opts": { path: "/ws", headers: { host: "ws.example.com" } },
	},
	{
		type: "vless", server: "example.com", port: 443, uuid: "a289c660-1b12-432b-a06c-c2ae469272b0", name: "vless-grpc",
		network: "grpc", tls: true, servername: "grpc.example.com", "client-fingerprint": "chrome",
		"grpc-opts": { "grpc-service-name": "TunService" },
	},
	{
		type: "vmess", server: "example.com", port: 443, uuid: "a289c660-1b12-432b-a06c-c2ae469272b0", name: "vmess-ws",
		cipher: "auto", alterId: 0, network: "ws", tls: true, servername: "ws.example.com",
		"ws-opts": { path: "/vmess", headers: { host: "ws.example.com" } },
	},
	{
		type: "tuic", server: "example.com", port: 443, uuid: "a289c660-1b12-432b-a06c-c2ae469272b0", name: "tuic",
		password: "secret", sni: "tuic.example.com", alpn: ["h3"], "skip-cert-verify": true,
		"congestion-controller": "bbr", "udp-relay-mode": "native",
	},
	{ type: "ss", server: "example.com", port: 8388, cipher: "aes-256-gcm", password: "secret", name: "shadowsocks" },
];
const outbounds = JSON.parse(renderSingbox(samples)).outbounds;
const workDir = mkdtempSync(path.join(tmpdir(), "chromego-singbox-check-"));
try {
	const configPath = path.join(workDir, "protocol-matrix.json");
	writeFileSync(configPath, JSON.stringify({ outbounds }, null, 2), "utf8");
	const matrixResult = run(["check", "--disable-color", "-c", configPath]);
	if (matrixResult.status === 0) {
		console.log(`  PASS  协议矩阵：${outbounds.map((o) => `${o.type}:${o.tag}`).join("、")}（${outbounds.length} 个出站）`);
	} else {
		failed += 1;
		console.error("  FAIL  协议矩阵\n" + (matrixResult.stderr || matrixResult.stdout));
	}
} finally {
	rmSync(workDir, { recursive: true, force: true });
}

if (failed) {
	console.error(`sing-box 内核校验失败：${failed} 项`);
	process.exit(1);
}
console.log("sing-box 内核校验全部通过");

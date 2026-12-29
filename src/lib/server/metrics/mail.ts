/**
 * Gmail SMTP sender and schedule configuration for the daily product metrics
 * digest.
 *
 * Uses `nodemailer` over TLS (`smtp.gmail.com:465` by default; GCE blocks
 * outbound port 25). When `METRICS_SMTP_USER` and `METRICS_SMTP_PASS` are
 * unset, sending and scheduling stay cleanly disabled while metrics collection
 * keeps running. Neither credentials nor email addresses are ever logged.
 */

import nodemailer from 'nodemailer';

export interface MailConfig {
	host: string;
	port: number;
	secure: boolean;
	user: string;
	pass: string;
	to: string;
	configured: boolean;
	scheduleRaw: string;
	production: boolean;
}

export interface DigestScheduleDecision {
	enabled: boolean;
	reason: string;
}

export interface MetricsMailMessage {
	subject: string;
	text: string;
	html: string;
}

export type MetricsMailer = (message: MetricsMailMessage) => Promise<void>;

const DEFAULT_SMTP_HOST = 'smtp.gmail.com';
const DEFAULT_SMTP_PORT = 465;

let customMailer: MetricsMailer | undefined;

function readEnv(env: Record<string, string | undefined>, name: string): string {
	return env[name]?.trim() ?? '';
}

function parsePort(raw: string): number {
	if (!raw) return DEFAULT_SMTP_PORT;
	const n = Number(raw);
	if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
	return DEFAULT_SMTP_PORT;
}

/** Resolves SMTP and digest schedule configuration from `env`. */
export function mailConfig(
	env: Record<string, string | undefined> = process.env
): MailConfig {
	const host = readEnv(env, 'METRICS_SMTP_HOST') || DEFAULT_SMTP_HOST;
	const port = parsePort(readEnv(env, 'METRICS_SMTP_PORT'));
	const user = readEnv(env, 'METRICS_SMTP_USER');
	const pass = readEnv(env, 'METRICS_SMTP_PASS');
	const to = readEnv(env, 'METRICS_EMAIL_TO') || user;
	const configured = Boolean(user && pass && to);

	return {
		host,
		port,
		secure: port === 465,
		user,
		pass,
		to,
		configured,
		scheduleRaw: readEnv(env, 'METRICS_DIGEST_SCHEDULE').toLowerCase(),
		production: env.NODE_ENV === 'production'
	};
}

/** Whether both SMTP credentials are configured for sending digests. */
export function isMailConfigured(
	env: Record<string, string | undefined> = process.env
): boolean {
	return mailConfig(env).configured;
}

/**
 * Decides whether this process should arm the 08:00 PT daily digest timer.
 *
 * - Always off under Vitest / `NODE_ENV=test`.
 * - Always off when `METRICS_DIGEST_SCHEDULE=off` or SMTP credentials are missing.
 * - `METRICS_DIGEST_SCHEDULE=on` enables it anywhere SMTP credentials are present.
 * - Unset (or unrecognized, logged once) enables it only under `NODE_ENV=production`
 *   when SMTP credentials are configured.
 */
export function digestScheduleDecision(
	env: Record<string, string | undefined> = process.env,
	warn: (message: string) => void = console.warn
): DigestScheduleDecision {
	if (env.VITEST || env.NODE_ENV === 'test') {
		return { enabled: false, reason: 'test environment' };
	}

	const cfg = mailConfig(env);
	const setting = cfg.scheduleRaw;

	if (setting === 'off') {
		return { enabled: false, reason: 'METRICS_DIGEST_SCHEDULE=off' };
	}

	if (setting === 'on') {
		if (!cfg.configured) {
			return { enabled: false, reason: 'SMTP not configured' };
		}
		return { enabled: true, reason: 'METRICS_DIGEST_SCHEDULE=on' };
	}

	if (setting) {
		warn(
			`[meridian] METRICS_DIGEST_SCHEDULE=${setting} is not "on" or "off"; read as unset`
		);
	}

	if (!cfg.production) {
		return { enabled: false, reason: 'non-production environment' };
	}

	if (!cfg.configured) {
		return { enabled: false, reason: 'SMTP not configured' };
	}

	return { enabled: true, reason: 'production default' };
}

/** Test seam: replaces SMTP delivery so tests never open network sockets. */
export function setMetricsMailer(mailer: MetricsMailer | null | undefined): void {
	customMailer = mailer ?? undefined;
}

/**
 * Sends a multipart (`text` + `html`) daily metrics digest over Gmail SMTP
 * (or through the installed test mailer).
 */
export async function sendMetricsDigest(message: MetricsMailMessage): Promise<void> {
	if (customMailer) {
		await customMailer(message);
		return;
	}

	const cfg = mailConfig();
	if (!cfg.configured) {
		throw new Error('Metrics SMTP is not configured');
	}

	const transporter = nodemailer.createTransport({
		host: cfg.host,
		port: cfg.port,
		secure: cfg.secure,
		auth: {
			user: cfg.user,
			pass: cfg.pass
		},
		connectionTimeout: 15_000,
		greetingTimeout: 15_000,
		socketTimeout: 30_000
	});

	try {
		await transporter.sendMail({
			from: `Meridian <${cfg.user}>`,
			to: cfg.to,
			subject: message.subject,
			text: message.text,
			html: message.html
		});
	} finally {
		transporter.close();
	}
}

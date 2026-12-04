import process from "node:process";
import { env } from "@config/env";
import type { Transporter } from "nodemailer";
import nodemailer from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import type StreamTransport from "nodemailer/lib/stream-transport";
import { logger } from "../server";

interface SendInfo {
	accepted?: unknown[];
	rejected?: unknown[];
}

/**
 * Email service for account emails. Links point at the frontend (CORS_ORIGIN).
 */
export class EmailService {
	private transporter: Transporter;

	constructor(private baseUrl: string = env.CORS_ORIGIN) {
		// Use a stub transport in test to avoid external SMTP and flakiness
		if (env.NODE_ENV === "test") {
			const options: StreamTransport.Options = {
				streamTransport: true,
				newline: "unix",
				buffer: true,
			};
			this.transporter = nodemailer.createTransport(options);
		} else {
			const options: SMTPTransport.Options = {
				host: process.env.EMAIL_HOST,
				port: Number(process.env.EMAIL_PORT),
				auth: {
					user: process.env.EMAIL_USER,
					pass: process.env.EMAIL_API_PSW,
				},
			};
			this.transporter = nodemailer.createTransport(options);
		}
	}

	private async send(to: string, subject: string, html: string, what: string): Promise<void> {
		try {
			const info: SendInfo = await this.transporter.sendMail({
				from: process.env.EMAIL_FROM,
				to,
				subject,
				html,
			});
			if ((info.accepted?.length ?? 0) > 0 || env.NODE_ENV === "test") {
				logger.info(`${what} email sent`);
			} else {
				logger.error(`${what} email rejected: ${info.rejected?.join(", ")}`);
			}
		} catch (error) {
			logger.error(`Error sending ${what} email: ${error}`);
			if (env.NODE_ENV !== "test") {
				throw new Error(`Failed to send ${what} email`);
			}
		}
	}

	async sendVerificationEmail(email: string, token: string): Promise<void> {
		const link = `${this.baseUrl}/auth/verifyEmail?token=${encodeURIComponent(token)}`;
		await this.send(
			email,
			"Verify your Matcha account",
			`<p>Please verify your email by clicking the link below:</p><a href="${link}">Verify Email</a>`,
			"verification",
		);
	}

	/** The link opens the frontend's reset page; the token is single-use and valid for 1 hour. */
	async sendPasswordResetEmail(email: string, token: string): Promise<void> {
		const link = `${this.baseUrl}/reset-password?token=${encodeURIComponent(token)}`;
		await this.send(
			email,
			"Reset your Matcha password",
			`<p>Reset your password with the link below. It expires in one hour.</p><a href="${link}">Reset Password</a>`,
			"password reset",
		);
	}
}

export const emailService = new EmailService();

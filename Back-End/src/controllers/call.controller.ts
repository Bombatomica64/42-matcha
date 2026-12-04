import { getIceServers } from "@utils/ice-servers";
import type { Request, Response } from "express";

export class CallController {
	/** GET /calls/ice-servers -> { iceServers: RTCIceServer[] } */
	getIceServers(_req: Request, res: Response): void {
		if (!res.locals.user?.id) {
			res.status(401).json({ error: "UNAUTHORIZED", message: "Unauthorized" });
			return;
		}
		res.json({ iceServers: getIceServers() });
	}
}

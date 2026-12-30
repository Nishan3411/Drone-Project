declare global {
  namespace Express {
    interface Request {
      actor?: {
        id: string;
        role: "unassigned" | "operator" | "commander" | "admin";
        sid: string;
      };
    }
  }
}

export {};

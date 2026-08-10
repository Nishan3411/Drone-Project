declare global {
  namespace Express {
    interface Request {
      actor?: {
        id: string;
        role: "unassigned" | "operator" | "commander" | "observer" | "admin";
        sid: string;
      };
    }
  }
}

export {};

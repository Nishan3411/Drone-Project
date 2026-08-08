declare global {
  namespace Express {
    interface Request {
      actor?: { id: string; role: "operator" | "commander" | "observer" | "admin"; sid: string };
    }
  }
}

export {};

import { createFileRoute, redirect } from "@tanstack/react-router";

/** The old payload bay page: the kits now fly with the courier, shown on the Drones page. */
export const Route = createFileRoute("/payload")({
  beforeLoad: () => {
    throw redirect({ to: "/drones", search: { drone: "courier" }, replace: true });
  },
});

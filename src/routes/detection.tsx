import { createFileRoute } from "@tanstack/react-router";
import { RescueDetectionStudio } from "@/features/rescue-detection/rescue-detection-studio";

export const Route = createFileRoute("/detection")({
  head: () => ({
    meta: [
      { title: "AI detection — AeroGuard" },
      {
        name: "description",
        content:
          "On-device AI scans the scout drone's video for people in flood water; an operator confirms each one.",
      },
      { property: "og:title", content: "AI detection — AeroGuard" },
    ],
  }),
  component: RescueDetectionStudio,
});

import { RouterProvider } from "react-router";
import { SessionProvider } from "./auth/SessionProvider";
import { router } from "./routes";
import { ConfirmProvider } from "./ui/ConfirmDialog";
import { ToastProvider } from "./ui/Toast";

export function App() {
  return (
    <SessionProvider>
      <ToastProvider>
        <ConfirmProvider>
          <RouterProvider router={router} />
        </ConfirmProvider>
      </ToastProvider>
    </SessionProvider>
  );
}

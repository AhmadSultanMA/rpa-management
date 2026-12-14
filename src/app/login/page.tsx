import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-linear-to-br from-[#00A39D]/[0.08] via-background to-[#F7941D]/[0.08] p-4">
      <Suspense
        fallback={
          <div className="text-xs text-muted-foreground">
            Memuat halaman login...
          </div>
        }
      >
        <LoginForm />
      </Suspense>
      <p className="mt-6 text-center text-[11px] text-muted-foreground">
        BSI IT Wholesale &amp; Automation • RPA Management Single Source of Truth
      </p>
    </div>
  );
}

import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    "/painel/:path*",
    "/api/orcamentos/:path*",
    "/api/propostas/:path*",
    "/api/clientes/:path*",
    "/api/equipamentos/:path*",
    "/api/projetos-fv/:path*",
  ],
};

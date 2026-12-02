import type { Metadata } from "next";
import { AdminDashboard } from "../../components/admin/AdminDashboard";
import { AdminLogin } from "../../components/admin/AdminLogin";
import { getAdminSession, isAdminConfigured } from "../../lib/admin-auth";
import { getBookStorageMode, getBooksForAdmin } from "../../lib/books-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function AdminPage() {
  const session = await getAdminSession();
  const configured = isAdminConfigured();
  const storageMode = getBookStorageMode();

  if (!session) {
    return <AdminLogin configured={configured} />;
  }

  const books = await getBooksForAdmin();
  return (
    <AdminDashboard
      initialBooks={books}
      username={session.username}
      storageMode={storageMode}
    />
  );
}

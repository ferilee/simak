"use client";

import { MuridBottomNav } from "../../../components/MuridBottomNav";
import { MuridHeader } from "../../../components/MuridHeader";
import { NotificationSettings } from "../../../components/NotificationSettings";

export default function NotifikasiMuridPage() {
  return (
    <main className="dashboard-shell mobile-shell murid-page-container murid-dark-mobile">
      <MuridHeader mobileTitle="Notifikasi" mobileSubtitle="Penugasan dan pengingat tenggat" />
      <div className="container mockup-page-content">
        <NotificationSettings variant="page" />
      </div>
      <MuridBottomNav active="notifikasi" />
    </main>
  );
}

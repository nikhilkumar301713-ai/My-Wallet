import { Link } from "react-router-dom";
import { ArrowRight, Bell, FileText, Smartphone } from "lucide-react";
import { PageHeading, Panel } from "../components/Design.jsx";

const topics = [
  { title: "Pair an Android device", path: "/payment-apps", action: "Open Link payment apps", icon: Smartphone,
    detail: "Install the companion, create a device key, then grant notification access on your phone. Review imported expenses in detection history." },
  { title: "Schedule a bill reminder", path: "/bills", action: "Open Bills & reminders", icon: Bell,
    detail: "Create a bill and use negative offsets for reminders before the due date. Use 0 to get a reminder on the due date." },
  { title: "Download a statement", path: "/reports", action: "Open Reports & statements", icon: FileText,
    detail: "Select a period and export a PDF or CSV. Statements describe your personal wallet records." },
];
export default function Help() {
  return <div className="wallet-finance"><PageHeading title="Help" description="Find the steps for your most common wallet tasks." />
    <div className="planning-grid">{topics.map(({ title, path, action, detail, icon: Icon }) =>
      <Panel key={path} title={title} action={<span className="category-mark"><Icon size={17} /></span>}>
        <p>{detail}</p><Link className="panel-link" to={path}>{action} <ArrowRight size={14} className="inline" /></Link>
      </Panel>)}</div>
  </div>;
}

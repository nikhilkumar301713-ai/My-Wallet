import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { Moon, Sun } from "lucide-react";
import toast from "react-hot-toast";
import axios from "../utils/axiosInstance.js";
import { clearUser, setUser } from "../redux/userSlice.js";
import { toggleTheme } from "../redux/themeSlice.js";
import { PageHeading, Panel } from "../components/Design.jsx";
import { errorMessage } from "../utils/finance.js";

const currencies = Intl.supportedValuesOf("currency");
const timezones = ["UTC", ...Intl.supportedValuesOf("timeZone")];
export default function Settings({ profile = false }) {
  const user = useSelector((state) => state.user.currentUser);
  const dark = useSelector((state) => state.theme.darkMode);
  const dispatch = useDispatch();
  const [name, setName] = useState(user?.name || "");
  const [currency, setCurrency] = useState(user?.currency || "USD");
  const [timezone, setTimezone] = useState(user?.timezone || "Asia/Kolkata");
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "" });
  const [busy, setBusy] = useState(false);

  async function update(event, handler, message) {
    event.preventDefault();
    setBusy(true);
    try { await handler(); toast.success(message); }
    catch (error) { toast.error(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <div className="wallet-finance">
    <PageHeading title={profile ? "Profile" : "Settings"}
      description={profile ? "Manage your account name and preferred currency." : "Manage appearance and account security."} />
    {profile ? <Panel title="Account details" description={user?.email}>
      <form className="wallet-finance entry-form" onSubmit={(event) => update(event, async () => {
        const { data } = await axios.put("/user/profile", { name, currency, timezone });
        dispatch(setUser(data.user));
      }, "Profile updated")}>
        <div className="entry-fields">
          <label>Full name<input value={name} required maxLength={100} autoComplete="name" onChange={(event) => setName(event.target.value)} /></label>
          <label>Preferred currency<select value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {currencies.map((code) => <option key={code}>{code}</option>)}
          </select></label>
        </div>
        <label>Transaction entry time zone<select value={timezone} onChange={(event) => setTimezone(event.target.value)}>
          {[...new Set(["Asia/Kolkata", timezone, ...timezones])].map((zone) => <option key={zone}>{zone}</option>)}
        </select></label>
        <div className="wallet-actions"><button className="wallet-primary" disabled={busy}>Save profile</button></div>
      </form>
    </Panel> : <>
      <Panel title="Appearance" description="Choose the theme for this browser.">
        <button onClick={() => dispatch(toggleTheme())}>{dark ? <Sun size={16} /> : <Moon size={16} />}
          {dark ? "Switch to light theme" : "Switch to dark theme"}</button>
      </Panel>
      <Panel title="Account preferences" description="Change your name and wallet display currency."
        action={<Link to="/profile" className="wallet-secondary">Open profile</Link>} />
      {user?.authProvider === "local" && <Panel title="Change password">
        <form className="wallet-finance entry-form" onSubmit={(event) => update(event, async () => {
          await axios.put("/user/change-password", passwords);
          setPasswords({ currentPassword: "", newPassword: "" });
          dispatch(clearUser());
        }, "Password changed. Sign in again.")}>
          <div className="entry-fields">
            <label>Current password<input type="password" autoComplete="current-password" required value={passwords.currentPassword}
              onChange={(event) => setPasswords({ ...passwords, currentPassword: event.target.value })} /></label>
            <label>New password<input type="password" autoComplete="new-password" minLength={8} required value={passwords.newPassword}
              onChange={(event) => setPasswords({ ...passwords, newPassword: event.target.value })} /></label>
          </div>
          <div className="wallet-actions"><button className="wallet-primary" disabled={busy}>Update password</button></div>
        </form>
      </Panel>}
    </>}
  </div>;
}

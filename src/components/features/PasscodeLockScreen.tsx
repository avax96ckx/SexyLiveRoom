import { useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

interface PasscodeLockScreenProps {
  onUnlock: () => void;
  passcode: string;
}

export default function PasscodeLockScreen({ onUnlock, passcode }: PasscodeLockScreenProps) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);
  const [shake, setShake] = useState(false);
  const failedRef = useRef(0);
  const [showHelp, setShowHelp] = useState(false);
  const [failedDisplay, setFailedDisplay] = useState(0);
  const pinLength = passcode?.length || 4;

  function triggerError(newFailed: number) {
    setError(true);
    setShake(true);
    setPin("");
    setFailedDisplay(newFailed);
    if (newFailed >= 3) {
      setShowHelp(true);
      void Promise.resolve(supabase.from("user_profiles").select("id").eq("is_admin", true).limit(1).single()).then(({ data: adminProf }) => {
        if (adminProf) {
          const username = localStorage.getItem("slr_username") || "Mtu asiyejulikana";
          supabase.from("notifications").insert({ user_id: adminProf.id, title: "⚠️ Passcode Imeshindwa", message: username + " amejaribu passcode mara " + newFailed + " na ameshindwa. Wasiliana nao ili uwasaidie.", type: "system" });
          supabase.from("messages").insert({ sender_id: adminProf.id, receiver_id: adminProf.id, content: "⚠️ TAARIFA: Mtumiaji " + username + " amejaribu passcode mara " + newFailed + " na ameshindwa. Huenda anahitaji msaada wa kufungua akaunti yake." });
        }
      }).catch(() => {});
    }
    setTimeout(() => { setError(false); setShake(false); }, 1200);
  }

  function checkPin(value: string) {
    if (value === passcode) {
      onUnlock();
    } else if (value.length >= pinLength) {
      failedRef.current += 1;
      triggerError(failedRef.current);
    }
  }

  function addDigit(digit: string) {
    if (error) return;
    const newPin = pin + digit;
    setPin(newPin);
    if (newPin.length >= pinLength) setTimeout(() => checkPin(newPin), 80);
  }

  async function requestHelp() {
    try {
      const { data: setting } = await supabase.from("app_settings").select("value").eq("key", "whatsapp_support").single();
      const adminWA = (setting?.value || "+255655299602").replace(/\D/g, "");
      const username = localStorage.getItem("slr_username") || localStorage.getItem("slr_user_phone") || "Sijui";
      const msg = encodeURIComponent("Habari Admin, nimesahau passcode ya SexyRoom. Jina langu: " + username);
      window.open("https://wa.me/" + adminWA + "?text=" + msg, "_blank");
    } catch {
      window.open("https://wa.me/255655299602", "_blank");
    }
  }

  return (
    <div className="fixed inset-0 z-[9998] flex flex-col items-center justify-center bg-background" style={{ userSelect: "none" }}>
      <div className="w-full max-w-sm px-8 text-center">
        <div className={"text-5xl mb-4 " + (error ? "animate-bounce" : "")}>🔒</div>
        <h2 className="text-white font-black text-2xl mb-1">Weka Passcode</h2>
        <p className="text-gray-500 text-sm mb-8">Ingiza PIN yako ya kufungua app</p>
        <div className={"flex gap-4 justify-center mb-10 " + (shake ? "animate-pulse" : "")}>
          {Array.from({ length: pinLength }).map((_, i) => (
            <div key={i} className={"w-4 h-4 rounded-full border-2 transition-all duration-150 " + (
              i < pin.length
                ? error ? "bg-red-500 border-red-500 scale-110" : "bg-primary border-primary scale-110"
                : error ? "border-red-500 bg-red-500/20" : "border-gray-600"
            )} />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-3 mb-4">
          {["1","2","3","4","5","6","7","8","9"].map(digit => (
            <button key={digit} onClick={() => addDigit(digit)}
              className="h-16 rounded-2xl text-white font-bold text-xl transition-all active:scale-90 active:bg-primary/30"
              style={{ background: error ? "rgba(220,38,38,0.15)" : "rgba(26,10,26,0.9)", border: "1px solid " + (error ? "rgba(220,38,38,0.3)" : "rgba(255,255,255,0.08)") }}>
              {digit}
            </button>
          ))}
          <div className="h-16" />
          <button onClick={() => addDigit("0")}
            className="h-16 rounded-2xl text-white font-bold text-xl transition-all active:scale-90 active:bg-primary/30"
            style={{ background: error ? "rgba(220,38,38,0.15)" : "rgba(26,10,26,0.9)", border: "1px solid " + (error ? "rgba(220,38,38,0.3)" : "rgba(255,255,255,0.08)") }}>
            0
          </button>
          <button onClick={() => setPin(value => value.slice(0, -1))}
            className="h-16 rounded-2xl text-white font-bold text-xl transition-all active:scale-90"
            style={{ background: "rgba(26,10,26,0.9)", border: "1px solid rgba(255,255,255,0.08)" }}>
            ⌫
          </button>
        </div>
        {error && failedDisplay < 3 && <p className="text-red-400 text-sm font-semibold animate-pulse">PIN si sahihi! Majaribio yaliyobaki: {3 - failedDisplay}</p>}
        {error && failedDisplay === 0 && <p className="text-red-400 text-sm font-semibold">PIN si sahihi, jaribu tena</p>}
        {showHelp && (
          <div className="mt-4 space-y-3">
            <p className="text-red-400 text-sm font-semibold">⚠️ Umejaribu mara nyingi mno</p>
            <button onClick={requestHelp}
              className="w-full py-3 rounded-2xl bg-green-600 text-white font-black text-base flex items-center justify-center gap-2 active:scale-95">
              💬 Omba Msaada kwa Admin (WhatsApp)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

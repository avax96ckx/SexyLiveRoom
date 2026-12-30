import { Phone, PhoneOff, Video } from "lucide-react";

export interface IncomingCallInfo {
  callerId: string;
  callerName: string;
  callerAvatar?: string;
  isVideo: boolean;
  channel: string;
}

interface IncomingCallOverlayViewProps {
  incomingCall: IncomingCallInfo;
  onAccept: () => void;
  onDecline: () => void;
}

export default function IncomingCallOverlayView({
  incomingCall,
  onAccept,
  onDecline,
}: IncomingCallOverlayViewProps) {
  return (
    <div className="fixed inset-x-0 top-0 z-[500] flex justify-center pt-4 px-4" style={{ pointerEvents: 'none' }}>
      <div className="w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl"
        style={{ background: 'linear-gradient(135deg, rgba(10,3,15,0.97), rgba(30,8,30,0.97))', border: '1px solid rgba(255,20,147,0.5)', backdropFilter: 'blur(20px)', pointerEvents: 'auto', animation: 'slideDown 0.3s ease' }}>
        <div className="p-4 flex items-center gap-4">
          <div className="relative flex-shrink-0">
            <div className="w-14 h-14 rounded-full overflow-hidden border-2 border-primary">
              {incomingCall.callerAvatar ? <img src={incomingCall.callerAvatar} className="w-full h-full object-cover" alt="" /> :
                <div className="w-full h-full gradient-pink flex items-center justify-center"><span className="text-white font-black text-xl">{incomingCall.callerName[0]?.toUpperCase()}</span></div>}
            </div>
            <div className="absolute inset-0 rounded-full border-2 border-primary animate-ping opacity-50" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white font-black text-base truncate">{incomingCall.callerName}</p>
            <p className="text-gray-400 text-sm flex items-center gap-1">
              {incomingCall.isVideo ? <Video className="w-3 h-3 text-blue-400" /> : <Phone className="w-3 h-3 text-green-400" />}
              {incomingCall.isVideo ? 'Video Call' : 'Simu ya Sauti'} inaingia...
            </p>
          </div>
          <div className="flex gap-2 flex-shrink-0">
            <button onClick={onDecline} className="w-12 h-12 rounded-full bg-red-600 flex items-center justify-center active:scale-90 transition-transform" style={{ boxShadow: '0 4px 15px rgba(220,38,38,0.5)' }}>
              <PhoneOff className="w-5 h-5 text-white" />
            </button>
            <button onClick={onAccept} className="w-12 h-12 rounded-full bg-green-600 flex items-center justify-center active:scale-90 transition-transform" style={{ boxShadow: '0 4px 15px rgba(34,197,94,0.5)' }}>
              {incomingCall.isVideo ? <Video className="w-5 h-5 text-white" /> : <Phone className="w-5 h-5 text-white" />}
            </button>
          </div>
        </div>
      </div>
      <style>{`@keyframes slideDown { from { transform: translateY(-120%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }`}</style>
    </div>
  );
}

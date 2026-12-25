import type {Event,User} from '@/lib/api';
import {billingAccessLabel,hasVerifiedPaidAccess} from '@/lib/billing-journey';
import './commercial-journey.css';
/** Derived from saved room records, not browser checkboxes. Hide for regular hosts
 * and never show a host subscription requirement to an invited member. */
export default function HostLaunchGuide({room,user,onInvite,onSchedule,onPlans}:{
 room:Event;user:User;onInvite:()=>void;onSchedule:()=>void;onPlans:()=>void
}){
 if(room.role!=='host'||room.status==='ended'||room.game_count!==0)return null;
 const canSchedule=hasVerifiedPaidAccess(user)||user.plan==='lifetime'||user.free_game_available===true;
 return <section className="pkr-commercial-journey" aria-label="First game setup" data-testid="first-game-guide">
  <span className="pkr-eyebrow">YOUR FIRST GAME</span>
  <h2>Get your room ready</h2><p>{billingAccessLabel(user)}. Your private room is saved.</p>
  <ol className="pkr-commercial-steps">
   <li><strong>Room created</strong><span>Use this room for your private group.</span></li>
   <li><strong>Invite your players</strong><span>Invited players can join without a paid host plan.</span><button type="button" className="btn btn-ghost" onClick={onInvite}>Invite players</button></li>
   <li><strong>Schedule your first game</strong><span>{canSchedule?'Choose a date and the game settings available to your plan.':'Check your hosting plan before scheduling. Existing records remain accessible.'}</span><button type="button" className="btn btn-primary" onClick={canSchedule?onSchedule:onPlans}>{canSchedule?'Schedule game':'Review host access'}</button></li>
  </ol>
  <p>Need help setting up? <a href="/support">First-game guide</a></p>
 </section>
}

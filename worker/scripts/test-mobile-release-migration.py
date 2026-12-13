#!/usr/bin/env python3
"""Rehearse mobile migration and the exact reviewed close SQL; no remote access."""
import json
import sqlite3
from pathlib import Path
root=Path(__file__).resolve().parents[1]
db=sqlite3.connect(":memory:")
db.executescript((root/"staging.schema.sql").read_text())
for name in ("20261024_staging_integrity.sql","20261025_staging_rsvp_board.sql","20261031_rsvp_custom_choice.sql","20261025_staging_phone_members.sql","20261026_push_rooms.sql","20261029_room_player_profiles.sql","20261126_club_planning.sql","20261126_club_extras.sql","20261129_notification_centre.sql","20261129_host_planning_sync.sql","20261130_financial_actor_audit.sql","20261130_reviewed_history.sql","20261211_mobile_release.sql"):
 db.executescript((root/"migrations"/name).read_text())
db.executescript((root/"migrations/20261211_mobile_release.sql").read_text())
db.execute("INSERT INTO pkr_account_deletion_requests(id,user_id,status) VALUES('one','fixture','requested')")
try:
 db.execute("INSERT INTO pkr_account_deletion_requests(id,user_id,status) VALUES('two','fixture','requested')")
except sqlite3.IntegrityError:
 pass
else: raise AssertionError("Duplicate open deletion request accepted")
assert db.execute("SELECT COUNT(*) FROM pkr_account_deletion_requests").fetchone()[0]==1
assert db.execute("SELECT COUNT(*) FROM pkr_room_merge_cutover").fetchone()[0]==0
source=(root/"src/routes/games.ts").read_text()
needle="INSERT INTO settlements(id,game_id,idempotency_key,payload_json)\n    VALUES(?,?,CASE WHEN"
guard=source.split(needle,1)
assert len(guard)==2
sql=needle+guard[1].split("\x60).bind",1)[0]
# Expand the exact shared SQL expression used by the Worker template.
receipts=(root/"src/reopen-cash.ts").read_text().split("export const receiptsSQL=\x60",1)[1].split("\x60",1)[0]
assert sql.count("${receiptsSQL}")==1
sql=sql.replace("${receiptsSQL}",receipts)
def bindings(game,roster,evidence):
 return ("settlement",game,game,game,game,game,game,evidence,game,game,game,len(roster),json.dumps(roster),game,"native-close-fixture000000","{}")
params=bindings("missing",[],"[]")
assert sql.count("?")==len(params)
try:
 db.execute(sql,params)
except sqlite3.IntegrityError:
 pass
else: raise AssertionError("Missing active reviewed game allowed settlement")
assert db.execute("SELECT COUNT(*) FROM settlements").fetchone()[0]==0
print("PASS: mobile schema, request uniqueness, unactivated alias store, and reviewed settlement guard (in-memory).")

db.executescript("""
 INSERT INTO users(id,name,email,google_sub) VALUES('h','Fixture','h@fixture.invalid','mock');
 INSERT INTO events(id,name,host_id,buy_in) VALUES('room','Fixture','h',1000);
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('g','room',123,'active');
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout)
 VALUES('g','a','A',1,1,1000,0),('g','b','B',2,1,1000,2000);
 INSERT INTO paid_carryover(game_id,from_user,to_user,amount,paid_at) VALUES('g','a','b',1000,123);
""")
db.row_factory=sqlite3.Row
roster=[dict(row) for row in db.execute("SELECT * FROM game_players WHERE game_id='g'")]
evidence=db.execute(receipts,("g",)).fetchone()[0]
assert json.loads(evidence)[0]["paid_at"]==123
db.execute("UPDATE paid_carryover SET paid_at=456 WHERE game_id='g'")
try:
 db.execute(sql,bindings("g",roster,evidence))
except sqlite3.IntegrityError:
 pass
else: raise AssertionError("Changed receipt allowed stale settlement")
assert db.execute("SELECT COUNT(*) FROM settlements").fetchone()[0]==0
current=db.execute(receipts,("g",)).fetchone()[0]
db.execute(sql,bindings("g",roster,current))
assert db.execute("SELECT COUNT(*) FROM settlements").fetchone()[0]==1
print("PASS: changed payment evidence rejects a stale close and a fresh review succeeds.")

# Exercise the exact atomic offline cash update on a fresh active cash game.
offline_sql=(root/"src/offline-cash.ts").read_text().split("export const offlineSeatSQL=\x60",1)[1].split("\x60",1)[0]
db.executescript("""
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('offline','room',456,'active');
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout)
 VALUES('offline','a','A',1,1,1000,NULL);
""")
revision=db.execute("SELECT revision FROM game_player_revisions WHERE game_id='offline' AND user_id='a'").fetchone()[0]
def offline_bindings(rev, seat=1, game="offline"):
 return (3,3000,2500,game,"a",seat,1,1000,None,game,game,"a",rev,game,game,game,game,game)
assert offline_sql.count("?")==len(offline_bindings(revision))
assert db.execute(offline_sql,offline_bindings(revision,2)).rowcount==0
assert db.execute(offline_sql,offline_bindings(revision-1)).rowcount==0
db.execute("INSERT INTO paid_carryover(game_id,from_user,to_user,amount,paid_at) VALUES('offline','a','b',1000,123)")
assert db.execute(offline_sql,offline_bindings(revision)).rowcount==0
db.execute("DELETE FROM paid_carryover WHERE game_id='offline'")
assert db.execute(offline_sql,offline_bindings(revision)).rowcount==1
assert tuple(db.execute("SELECT buy_ins,buy_in_total,cashout FROM game_players WHERE game_id='offline'").fetchone())==(3,3000,2500)
assert db.execute("SELECT revision FROM game_player_revisions WHERE game_id='offline' AND user_id='a'").fetchone()[0]==revision+1
assert db.execute(offline_sql,offline_bindings(revision)).rowcount==0
print("PASS: atomic offline cash record rejects stale revisions, moved seats, paid carryovers and duplicate submission.")

# Actual guarded clock SQL and actor audit, in the disposable database.
clock_source=(root/"src/offline-clock.ts").read_text()
clock_sql=clock_source.split("export const offlineClockSQL=\x60",1)[1].split("\x60",1)[0]
clock_audit=clock_source.split("export const offlineClockAuditSQL=\x60",1)[1].split("\x60",1)[0]
db.executescript("""
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('clock','room',789,'active');
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout)
 VALUES('clock','a','A',1,1,1000,NULL),('clock','b','B',2,1,1000,NULL);
 INSERT INTO tournament_state(game_id,status,current_level,level_started_at,paused_elapsed) VALUES('clock','running',1,980,0);
 INSERT INTO tournament_levels(id,game_id,level_num,small_blind,big_blind,ante,duration_secs,is_break)
 VALUES('clock1','clock',1,25,50,0,60,0),('clock2','clock',2,50,100,0,60,0);
 INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id) VALUES('clock','h','native_offline_clock_sync','clock-fixture');
""")
clock_levels=[[1,25,50,0,60,0],[2,50,100,0,60,0]]
clock_seats=[['a',1,1,1000,None],['b',2,1,1000,None]]
clock_args=(2,1045,5,'clock','running',1,980,0,*(['clock']*5),*sum(([ 'clock',len(rows),json.dumps(rows),'clock'] for rows in (clock_levels,[],[],clock_seats)),[]))
assert clock_sql.count("?")==len(clock_args)
db.execute("UPDATE game_players SET buy_in_total=2000 WHERE game_id='clock' AND user_id='a'")
assert db.execute(clock_sql,clock_args).rowcount==0
try:
 db.execute(clock_audit,('{}','{}','clock'))
except sqlite3.IntegrityError:
 pass
else: raise AssertionError("Stale clock was audited as a successful update")
db.execute("UPDATE game_players SET buy_in_total=1000 WHERE game_id='clock' AND user_id='a'")
assert db.execute(clock_sql,clock_args).rowcount==1
assert db.execute(clock_audit,('{}','{}','clock')).rowcount==1
assert tuple(db.execute("SELECT status,current_level,level_started_at,paused_elapsed FROM tournament_state WHERE game_id='clock'").fetchone())==('paused',2,1045,5)
assert db.execute("SELECT COUNT(*) FROM pkr_financial_actor_events WHERE game_id='clock' AND entity_type='tournament_clock' AND actor_id='h'").fetchone()[0]==1
assert db.execute(clock_sql,clock_args).rowcount==0
print("PASS: offline tournament clock exact evidence guard and actor audit.")

# Exercise the actual guarded observed-hand INSERT and its audit statement.
hand_source=(root/"src/offline-hand.ts").read_text()
def hand_fragment(name):
 return hand_source.split("export const "+name+"=\x60",1)[1].split("\x60",1)[0]
hand_guard=hand_fragment("observedHandGuardSQL")
hand_insert=hand_fragment("observedActionInsertSQL").replace("${observedHandGuardSQL}",hand_guard)
hand_board=hand_fragment("observedBoardSQL").replace("${observedHandGuardSQL}",hand_guard)
hand_audit=hand_fragment("observedHandAuditSQL")
db.executescript("""
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('handgame','room',900,'active');
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout)
 VALUES('handgame','a','A',1,1,1000,NULL),('handgame','b','B',2,1,1000,NULL);
 INSERT INTO hands(id,game_id,hand_no,dealer_seat,sb_seat,bb_seat,straddle,board,pot_chips,mode)
 VALUES('handfixture','handgame',1,1,1,2,0,'[]',0,'manual');
 INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id) VALUES('handgame','h','native_offline_hand_action','hand-fixture');
""")
aid='native-observed-11111111-1111-4111-8111-111111111111'
def hand_args(pot=0,count=0,last=None):
 g='handgame';h='handfixture';roster=[['a',1,1,'A'],['b',2,1,'B']]
 return (h,g,'manual',pot,'[]',g,h,h,count,h,last,g,len(roster),json.dumps(roster),g,g,g,g,g)
insert=(aid,'handfixture','handgame','a','A','pre','bet',50,*hand_args())
assert hand_insert.count("?")==len(insert)
db.execute("UPDATE game_players SET seat_number=3 WHERE game_id='handgame' AND user_id='b'")
assert db.execute(hand_insert,insert).rowcount==0
try: db.execute(hand_audit,('hand_action',aid,'insert',None,'{}','handgame'))
except sqlite3.IntegrityError: pass
else: raise AssertionError("Stale hand was audited as successful")
db.execute("UPDATE game_players SET seat_number=2 WHERE game_id='handgame' AND user_id='b'")
assert db.execute(hand_insert,insert).rowcount==1
assert db.execute(hand_audit,('hand_action',aid,'insert',None,'{}','handgame')).rowcount==1
db.execute("UPDATE hands SET pot_chips=50 WHERE id='handfixture'")
assert db.execute(hand_insert,insert).rowcount==0
assert db.execute(hand_board,('["A♠"]','handfixture','handgame',*hand_args(50,1,aid))).rowcount==1
assert db.execute(hand_audit,('hand_board','handfixture','update','{}','{}','handgame')).rowcount==1
assert db.execute("SELECT COUNT(*) FROM hand_actions WHERE hand_id='handfixture'").fetchone()[0]==1
print("PASS: observed hand rejects moved roster and duplicate append, and records the verified actor.")

# Rehearse new hand + opening stack transaction and guarded result insert.
lifecycle=(root/"src/offline-hand-lifecycle.ts").read_text()
def lifecycle_sql(name):
 return lifecycle.split("export const "+name+"=\x60",1)[1].split("\x60",1)[0].replace("${observedHandGuardSQL}",hand_guard)
start_sql=lifecycle_sql("offlineStartSQL")
opening_sql=lifecycle_sql("offlineOpeningSQL")
count_audit=lifecycle_sql("offlineCountAuditSQL")
result_sql=lifecycle_sql("offlineResultSQL")
db.executescript("""
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('fullgame','room',901,'active');
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total)
 VALUES('fullgame','a','A',1,1,1000),('fullgame','b','B',2,1,1000);
 INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id) VALUES('fullgame','h','native_offline_hand_start','full-fixture');
""")
g='fullgame';h='fullfixture';roster=[['a',1,1,'A'],['b',2,1,'B']];opening=[['a',1,100],['b',2,100]]
args=(h,g,1,1,1,2,0,g,0,9,g,g,2,json.dumps(roster),g,g,g,g,g)
assert start_sql.count("?")==len(args)
db.execute("UPDATE game_players SET seat_number=3 WHERE game_id=? AND user_id='b'",(g,))
assert db.execute(start_sql,args).rowcount==0
try: db.execute(count_audit,('hand',h,1,'insert',None,'{}',g))
except sqlite3.IntegrityError: pass
else: raise AssertionError("Stale start accepted")
db.execute("UPDATE game_players SET seat_number=2 WHERE game_id=? AND user_id='b'",(g,))
assert db.execute(start_sql,args).rowcount==1
assert db.execute(count_audit,('hand',h,1,'insert',None,'{}',g)).rowcount==1
db.execute("UPDATE games SET current_hand_no=1 WHERE id=?",(g,))
assert db.execute(opening_sql,(h,g,'h',json.dumps(opening),g)).rowcount==2
assert db.execute(count_audit,('hand_opening_stacks',h,2,'insert',None,'{}',g)).rowcount==1
assert db.execute(start_sql,args).rowcount==0
db.executemany("INSERT INTO hand_actions(id,hand_id,game_id,user_id,display_name,street,action,chips) VALUES(?,?,?,?,?,?,?,?)",
 [('fulla',h,g,'a','A','pre','allin',100),('fullb',h,g,'b','B','pre','allin',100)])
db.execute("UPDATE hands SET pot_chips=200 WHERE id=?",(h,))
history=[['fulla','a','A','pre','allin',100],['fullb','b','B','pre','allin',100]]
guard=(h,g,'full',200,'[]',g,h,h,2,h,'fullb',g,2,json.dumps(roster),g,g,g,g,g)
rargs=('result-fixture',h,g,'a','A',200,'{}',0,*guard,g,9,h,g,1,1,2,0,h,g,2,json.dumps(opening),h,g,json.dumps(history),h,g)
assert result_sql.count("?")==len(rargs)
db.execute("UPDATE hand_stack_baselines SET opening_chips=101 WHERE hand_id=? AND user_id='a'",(h,))
assert db.execute(result_sql,rargs).rowcount==0
db.execute("UPDATE hand_stack_baselines SET opening_chips=100 WHERE hand_id=? AND user_id='a'",(h,))
db.execute("UPDATE hands SET board='[\"A\"]' WHERE id=?",(h,))
assert db.execute(result_sql,rargs).rowcount==0
db.execute("UPDATE hands SET board='[]' WHERE id=?",(h,))
assert db.execute(result_sql,rargs).rowcount==1
assert db.execute(count_audit,('hand_result','result-fixture',1,'insert',None,'{}',g)).rowcount==1
assert db.execute(result_sql,rargs).rowcount==0
print("PASS: new full hand uses exact roster and opening counts; result rejects changed stacks, board and duplicate IDs.")

# Guard predecessor evidence inside the same start transaction.
prior_guard=lifecycle_sql("offlinePriorGuardSQL")
prior_history=[list(x) for x in db.execute("SELECT id,user_id,display_name,street,action,chips,rowid,created_at FROM hand_actions WHERE hand_id=? ORDER BY created_at,rowid",(h,))]
prior_opening=[list(x) for x in db.execute("SELECT user_id,display_name,seat_number,opening_chips FROM hand_stack_baselines WHERE hand_id=? ORDER BY seat_number",(h,))]
pargs=('next-fixture',h,g,1,1,1,2,0,'[]',200,'result-fixture','{}','A','a',0,
 h,g,len(prior_opening),json.dumps(prior_opening),h,g,h,g,len(prior_history),json.dumps(prior_history),h,g,'{}',g)
assert prior_guard.count("?")==len(pargs)
assert db.execute(prior_guard,pargs).rowcount==1
db.execute("UPDATE hand_results SET hole_cards='{\"changed\":true}' WHERE hand_id=?",(h,))
try: db.execute(prior_guard,pargs)
except sqlite3.IntegrityError: pass
else: raise AssertionError("Changed predecessor result allowed continuation")
print("PASS: consecutive hand start rejects changed predecessor evidence.")

# Cash boundary checks the full original roster and revisions, not merely
# the player being changed. Rebuy writes and the next hand are transactional.
cash_boundary=lifecycle_sql("offlineCashBoundarySQL")
rebuy_sql=lifecycle_sql("offlineRebuySQL")
db.executescript("""
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('rebuygame','room',902,'active');
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total)
 VALUES('rebuygame','a','A',1,1,1000),('rebuygame','b','B',2,1,1000);
 INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id) VALUES('rebuygame','h','native_offline_hand_start','rebuy-fixture');
""")
g='rebuygame'
before=[list(x) for x in db.execute("SELECT p.user_id,p.seat_number,p.buy_ins,p.buy_in_total,r.revision FROM game_players p JOIN game_player_revisions r ON r.game_id=p.game_id AND r.user_id=p.user_id WHERE p.game_id=? ORDER BY seat_number",(g,))]
args=('next-cash-hand',g,0,g,g,g,g,g,g,g,2,json.dumps(before),g,json.dumps(before),'{}',g)
assert cash_boundary.count("?")==len(args)
assert db.execute(cash_boundary,args).rowcount==1
row=before[1]
rebuy_args=(2,1500,g,row[0],row[1],row[2],row[3],g,row[0],row[4])
assert rebuy_sql.count("?")==len(rebuy_args)
# Explicit transaction rollback simulates the later hand insert conflicting.
db.execute("SAVEPOINT cash_rebuy_trial")
assert db.execute(rebuy_sql,rebuy_args).rowcount==1
db.execute("ROLLBACK TO cash_rebuy_trial")
db.execute("RELEASE cash_rebuy_trial")
assert tuple(db.execute("SELECT buy_ins,buy_in_total FROM game_players WHERE game_id=? AND user_id='b'",(g,)).fetchone())==(1,1000)
assert db.execute(rebuy_sql,rebuy_args).rowcount==1
assert db.execute(rebuy_sql,rebuy_args).rowcount==0
try: db.execute(cash_boundary,args)
except sqlite3.IntegrityError: pass
else: raise AssertionError("Stale cash roster allowed rebuy boundary")
assert db.execute("SELECT COUNT(*) FROM pkr_financial_actor_events WHERE game_id=? AND entity_type='game_players' AND actor_id='h' AND operation='update'",(g,)).fetchone()[0]==1
print("PASS: observed cash rebuy revision, complete cash roster, rollback and actor attribution.")

# Swap existing seats within one transaction; old hand records remain intact.
vacate_sql=lifecycle_sql("offlineSeatVacateSQL")
restore_sql=lifecycle_sql("offlineSeatRestoreSQL")
before=[list(x) for x in db.execute("SELECT p.user_id,p.seat_number,p.buy_ins,p.buy_in_total,r.revision FROM game_players p JOIN game_player_revisions r ON r.game_id=p.game_id AND r.user_id=p.user_id WHERE p.game_id=? ORDER BY seat_number",(g,))]
def vacate(row): return (g,row[0],row[1],row[2],row[3],g,row[0],row[4])
def restore(row,dest,extra=0): return (dest,row[2]+int(extra>0),row[3]+extra,g,row[0],row[2],row[3],g,row[0],row[4]+1,g,dest,row[0])
assert vacate_sql.count("?")==len(vacate(before[0]))
assert restore_sql.count("?")==len(restore(before[0],2))
db.execute("SAVEPOINT seat_collision")
assert db.execute(vacate_sql,vacate(before[0])).rowcount==1
assert db.execute(restore_sql,restore(before[0],2)).rowcount==0
db.execute("ROLLBACK TO seat_collision")
db.execute("RELEASE seat_collision")
for row in before: assert db.execute(vacate_sql,vacate(row)).rowcount==1
assert db.execute(restore_sql,restore(before[0],2)).rowcount==1
assert db.execute(restore_sql,restore(before[1],1,500)).rowcount==1
after=[list(x) for x in db.execute("SELECT p.user_id,p.seat_number,p.buy_ins,p.buy_in_total,r.revision FROM game_players p JOIN game_player_revisions r ON r.game_id=p.game_id AND r.user_id=p.user_id WHERE p.game_id=? ORDER BY seat_number",(g,))]
assert after==[[before[1][0],1,before[1][2]+1,before[1][3]+500,before[1][4]+2],[before[0][0],2,before[0][2],before[0][3],before[0][4]+2]]
assert db.execute(vacate_sql,vacate(before[0])).rowcount==0
print("PASS: cash seat swap preserves identity and revisions; occupied seat conflict rolls back.")

# Exercise the actual tournament boundary receipt guard and elimination SQL.
# All rows below are fictional; a conflicting insert must roll back the
# elimination and leave the complete predecessor and financial roster intact.
entry_source=(root/"src/tournament-hand-evidence.ts").read_text()
def entry_sql(name):
 return entry_source.split("export const "+name+"="+chr(96),1)[1].split(chr(96),1)[0]
entry_snapshot=entry_sql("tournamentEntriesSQL")
entry_guard=entry_sql("tournamentEntryBoundarySQL").replace("${tournamentEntriesSQL}",entry_snapshot)
elimination_sql=lifecycle_sql("offlineTournamentEliminationSQL")
db.executescript("""
 INSERT INTO games(id,event_id,scheduled_at,status,current_hand_no) VALUES('tourgame','room',903,'active',1);
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total)
 VALUES('tourgame','a','A',1,1,1000),('tourgame','b','B',2,1,1000),('tourgame','c','C',3,1,1000);
 INSERT INTO tournament_state(game_id,status,total_chips_in_play) VALUES('tourgame','running',300);
 INSERT INTO hands(id,game_id,hand_no,dealer_seat,sb_seat,bb_seat,mode,pot_chips)
 VALUES('tourprev','tourgame',1,1,3,2,'full',220);
 INSERT INTO hand_results(id,game_id,hand_id,winner_name,pot_chips)
 VALUES('tourresult','tourgame','tourprev','A',220);
 INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id)
 VALUES('tourgame','h','native_offline_hand_start','tour-fixture');
""")
g='tourgame'
snapshot=db.execute(entry_snapshot,(g,)).fetchone()[0]
assert json.loads(snapshot)==[]
eargs=('tour-next',g,1,g,g,snapshot,'{}',g)
assert entry_guard.count("?")==len(eargs)
assert db.execute(entry_guard,eargs).rowcount==1
db.execute("SAVEPOINT conflicting_receipt")
db.execute("INSERT INTO tournament_rebuys(id,game_id,player_name,type,chips,amount_paid) VALUES('tour-receipt',?,'C','rebuy',100,1000)",(g,))
try: db.execute(entry_guard,eargs)
except sqlite3.IntegrityError: pass
else: raise AssertionError("Changed additional-entry receipts accepted")
db.execute("ROLLBACK TO conflicting_receipt")
db.execute("RELEASE conflicting_receipt")
eargs2=('tour-elim',g,'C',3,g,1,g,g,3,g,'C',g,'c',3,'C',g,'C',3)
assert elimination_sql.count("?")==len(eargs2)
db.execute("SAVEPOINT elimination_conflict")
assert db.execute(elimination_sql,eargs2).rowcount==1
assert db.execute(count_audit,('observed_tournament_elimination','tour-elim',1,'insert',None,'{}',g)).rowcount==1
# Deliberately stale next hand: should not commit the elimination.
remaining=[['a',1,1,'A'],['b',2,1,'B']]
next_args=('tour-next',g,2,1,1,2,0,g,1,9,g,g,2,json.dumps(remaining),g,g,g,g,g)
stale=list(next_args);stale[8]=99
assert db.execute(start_sql,tuple(stale)).rowcount==0
try: db.execute(count_audit,('hand','tour-next',1,'insert',None,'{}',g))
except sqlite3.IntegrityError: pass
else: raise AssertionError("Conflicting next hand accepted")
db.execute("ROLLBACK TO elimination_conflict")
db.execute("RELEASE elimination_conflict")
assert db.execute("SELECT COUNT(*) FROM tournament_eliminations WHERE game_id=?",(g,)).fetchone()[0]==0
# An elimination and its matching next active roster can now be committed.
assert db.execute(elimination_sql,eargs2).rowcount==1
assert db.execute(elimination_sql,eargs2).rowcount==0
assert db.execute(start_sql,next_args).rowcount==1
assert db.execute(count_audit,('hand','tour-next',1,'insert',None,'{}',g)).rowcount==1
assert db.execute("SELECT finishing_position FROM tournament_eliminations WHERE game_id=? AND player_name='C'",(g,)).fetchone()[0]==3
assert tuple(db.execute("SELECT COUNT(*),SUM(buy_in_total) FROM game_players WHERE game_id=?",(g,)).fetchone())==(3,3000)
assert db.execute("SELECT COUNT(*) FROM hands WHERE game_id=?",(g,)).fetchone()[0]==2
print("PASS: tournament receipt guard, duplicate elimination protection, rollback, remaining hand roster and retained entries.")

# Final elimination is a terminal boundary, not an extra hand or settlement.
finish_guard=lifecycle_sql("offlineTournamentFinishGuardSQL")
db.execute("UPDATE games SET current_hand_no=2 WHERE id=?",(g,))
db.execute("INSERT INTO hand_results(id,game_id,hand_id,winner_name,pot_chips) VALUES('tourlast',?,'tour-next','A',0)",(g,))
snap=db.execute(entry_snapshot,(g,)).fetchone()[0]
eargs=('tour-next',g,2,g,g,snap,'{}',g)
def final_guard(roster):
 return ('tour-next',g,2,9,g,len(roster),json.dumps(roster),g,g,g,g,g,'{}',g)
assert finish_guard.count("?")==len(final_guard(remaining))
assert db.execute(entry_guard,eargs).rowcount==1
assert db.execute(finish_guard,final_guard(remaining)).rowcount==1
final_args=('tour-final-elim',g,'B',2,g,2,g,g,2,g,'B',g,'b',2,'B',g,'B',2)
db.execute("SAVEPOINT final_roster_conflict")
assert db.execute(elimination_sql,final_args).rowcount==1
try: db.execute(finish_guard,final_guard([remaining[1]]))
except sqlite3.IntegrityError: pass
else: raise AssertionError("Wrong remaining player accepted")
db.execute("ROLLBACK TO final_roster_conflict")
db.execute("RELEASE final_roster_conflict")
assert db.execute(elimination_sql,final_args).rowcount==1
assert db.execute(finish_guard,final_guard([remaining[0]])).rowcount==1
assert db.execute("SELECT COUNT(*) FROM hands WHERE game_id=?",(g,)).fetchone()[0]==2
assert db.execute("SELECT COUNT(*) FROM settlements WHERE game_id=?",(g,)).fetchone()[0]==0
assert db.execute("SELECT status FROM games WHERE id=?",(g,)).fetchone()[0]=='active'
assert tuple(db.execute("SELECT COUNT(*),SUM(buy_in_total) FROM game_players WHERE game_id=?",(g,)).fetchone())==(3,3000)
print("PASS: terminal boundary retains entries and history, rejects wrong survivor and does not settle or start a hand.")

# Additional entries are atomic with the hand boundary; no actual payment is made.
credit_sql=entry_sql("offlineTournamentEntryCreditSQL")
receipt_sql=entry_sql("offlineTournamentEntryReceiptSQL")
# A fresh isolated fixture, using the same schema and audited transaction.
db.executescript("""
 INSERT INTO games(id,event_id,scheduled_at,status,current_hand_no) VALUES('entrygame','room',904,'active',0);
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total) VALUES('entrygame','a','A',1,1,1000),('entrygame','b','B',2,1,1000);
 INSERT INTO tournament_state(game_id,status,current_level,starting_chips,buy_in_amount,rebuy_allowed,rebuy_levels,addon_allowed,addon_chips,total_chips_in_play) VALUES('entrygame','running',1,100,1000,1,4,1,50,200);
 INSERT INTO tournament_levels(game_id,level_num,small_blind,big_blind,ante,duration_secs,is_break) VALUES('entrygame',1,1,2,0,600,0);
 INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id) VALUES('entrygame','h','native_offline_hand_start','entry-fixture');
""")
g='entrygame'
args=(100,g,1,100,1,4,1,50,'rebuy',100,'rebuy',100,9007199254740891,'entry1',0,'B','b',2,'B')
receipt=('entry1',g,'B','rebuy',100,2000)
assert credit_sql.count("?")==len(args)
assert receipt_sql.count("?")==len(receipt)
db.execute("SAVEPOINT changed_entry_policy")
stale=list(args);stale[2]=2
assert db.execute(credit_sql,stale).rowcount==0
assert db.execute(receipt_sql,receipt).rowcount==0
try: db.execute(count_audit,('observed_tournament_entry','entry1',1,'insert',None,'{}',g))
except sqlite3.IntegrityError: pass
else: raise AssertionError("Stale entry policy accepted")
db.execute("ROLLBACK TO changed_entry_policy")
db.execute("RELEASE changed_entry_policy")
assert db.execute(credit_sql,args).rowcount==1
assert db.execute(receipt_sql,receipt).rowcount==1
assert db.execute(count_audit,('observed_tournament_entry','entry1',1,'insert',None,'{}',g)).rowcount==1
assert db.execute(credit_sql,args).rowcount==0
assert db.execute(receipt_sql,receipt).rowcount==0
assert db.execute("SELECT total_chips_in_play FROM tournament_state WHERE game_id=?",(g,)).fetchone()[0]==300
assert tuple(db.execute("SELECT COUNT(*),SUM(amount_paid) FROM tournament_rebuys WHERE game_id=?",(g,)).fetchone())==(1,2000)
assert tuple(db.execute("SELECT COUNT(*),SUM(buy_in_total) FROM game_players WHERE game_id=?",(g,)).fetchone())==(2,2000)
print("PASS: additional tournament entry receipt is counted once with verified policy and no participant ledger rewrite.")

# Forward stage change is guarded and can coexist with an additional entry.
stage_source=(root/"src/hand-stage-store.ts").read_text()
def stage_literal(name):
 return stage_source.split(name+"="+chr(96),1)[1].split(chr(96),1)[0]
stage_evidence=stage_literal("const evidenceSQL")
stage_guard=stage_literal("export const stageGuardSQL").replace("${evidenceSQL}",stage_evidence)
stage_advance=stage_literal("export const stageAdvanceSQL")
db.execute("UPDATE tournament_state SET level_started_at=100,paused_elapsed=0 WHERE game_id=?",(g,))
db.execute("INSERT INTO tournament_levels(game_id,level_num,small_blind,big_blind,ante,duration_secs,is_break) VALUES(?,2,2,4,0,600,0)",(g,))
levels=[[1,1,2,0,600,0],[2,2,4,0,600,0]]
before=['running',1,100,0];after=['paused',2,200,0];hand='stage-hand'
guard=(hand,g,0,g,*before,g,g,len(levels),json.dumps(levels),g,g,hand,json.dumps(before),json.dumps({'after':after}),g)
advance=(2,200,g,*before,hand)
assert stage_guard.count("?")==len(guard)
assert stage_advance.count("?")==len(advance)
db.execute("SAVEPOINT stage_rollback")
assert db.execute(stage_guard,guard).rowcount==1
assert db.execute(stage_advance,advance).rowcount==1
assert db.execute(count_audit,('observed_tournament_stage_advance',hand,1,'update',json.dumps(before),json.dumps(after),g)).rowcount==1
newargs=(100,g,2,100,1,4,1,50,'rebuy',100,'rebuy',100,9007199254740891,'stage-entry',0,'B','b',2,'B')
assert db.execute(credit_sql.replace("status='running'","status IN ('running','paused')"),newargs).rowcount==1
assert db.execute(receipt_sql,('stage-entry',g,'B','rebuy',100,2000)).rowcount==1
assert db.execute(count_audit,('observed_tournament_entry','stage-entry',1,'insert',None,'{}',g)).rowcount==1
db.execute("ROLLBACK TO stage_rollback")
db.execute("RELEASE stage_rollback")
assert tuple(db.execute("SELECT status,current_level,total_chips_in_play FROM tournament_state WHERE game_id=?",(g,)).fetchone())==('running',1,300)
assert db.execute("SELECT COUNT(*) FROM tournament_rebuys WHERE id='stage-entry'").fetchone()[0]==0
db.execute("UPDATE tournament_levels SET big_blind=6 WHERE game_id=? AND level_num=2",(g,))
try: db.execute(stage_guard,guard)
except sqlite3.IntegrityError: pass
else: raise AssertionError("Changed schedule was accepted")
print("PASS: observed stage and entry transaction can roll back together; changed schedule is rejected.")

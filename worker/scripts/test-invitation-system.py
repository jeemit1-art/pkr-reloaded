"""Actual invitation migration, tested on disposable SQLite only."""
import pathlib, sqlite3, time, tempfile, threading
root=pathlib.Path(__file__).resolve().parents[1]
migrations=["20261025_staging_rsvp_board.sql","20261025_staging_phone_members.sql","20261031_rsvp_custom_choice.sql","20261126_club_planning.sql","20261227_invitation_system.sql"]
def setup(db):
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript((root/"staging.schema.sql").read_text())
    for m in migrations: db.executescript((root/"migrations"/m).read_text())
    db.executescript((root/"migrations"/migrations[-1]).read_text())
    assert db.execute("SELECT enabled FROM pkr_invitation_policy").fetchone()==(0,)
    for u in ["host","otherhost","member","guest","wrong","extra"]:
        db.execute("INSERT INTO users(id,google_sub,email,name) VALUES(?,?,?,?)",(u,"google:"+u,u+"@example.invalid",u))
    for ev,host in [("club","host"),("other","otherhost")]:
        db.execute("INSERT INTO events(id,name,host_id) VALUES(?,?,?)",(ev,ev,host))
        db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES(?,?,'host')",(ev,host))
    db.execute("INSERT INTO event_members(event_id,user_id) VALUES('club','member')")
    for g,ev in [("game","club"),("game2","club"),("othergame","other"),("race","club")]:
        db.execute("INSERT INTO games(id,event_id,scheduled_at,seats) VALUES(?,?,?,?)",(g,ev,int(time.time())+7200,1 if g=="race" else 2))
    db.execute("UPDATE pkr_invitation_policy SET enabled=1")
    db.commit()
def issue(db,i,scope="game",game="game",audience="group",recipient=None,email=None,phone=None,limit=1,actor="host",role="member",expires=None):
    db.execute("INSERT INTO pkr_invitations(id,event_id,game_id,issued_by,scope,role,audience,recipient_id,recipient_email,recipient_phone_cipher,recipient_phone_lookup,recipient_name,token_hash,request_key,max_uses,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    (i,"club",game,actor,scope,role,audience,recipient,email,"encrypted-test" if phone else None,phone,"Test",i+"hash",i+"key",limit,expires if expires is not None else int(time.time())+3600))
def claim(db,i,u,status="pending"):
    db.execute("INSERT INTO pkr_invitation_claims(invitation_id,user_id,status) VALUES(?,?,?)",(i,u,status))
def approve(db,i,u,actor="host"):
    db.execute("UPDATE pkr_invitation_claims SET status='accepted',decided_by=?,decided_at=unixepoch() WHERE invitation_id=? AND user_id=?",(actor,i,u))
def fails(fn):
    try: fn()
    except sqlite3.IntegrityError: return
    raise AssertionError("Unsafe operation was accepted")
def scalar(db,sql,p=()): return db.execute(sql,p).fetchone()[0]
def rsvp(db,g,u,r,seat=None,status="yes"):
    db.execute("INSERT INTO game_rsvp_guests(id,game_id,display_name,status,arrival_option,choice_value,seat_number,edit_token_hash) VALUES(?,?,?,?,?,?,?,?)",(r,g,u,status,"19:00" if status=="yes" else "not-coming","19:00" if status=="yes" else "maybe",seat,r+"hash"))
    db.execute("INSERT INTO game_rsvp_member_links(game_id,user_id,rsvp_id) VALUES(?,?,?)",(g,u,r))
with tempfile.TemporaryDirectory() as d:
    path=str(pathlib.Path(d)/"invites.sqlite")
    db=sqlite3.connect(path);setup(db)
    fails(lambda:issue(db,"cross",game="othergame"))
    fails(lambda:issue(db,"nonhost",actor="member"))
    fails(lambda:issue(db,"badrole",role="cohost"))
    issue(db,"limited");claim(db,"limited","guest");claim(db,"limited","wrong")
    assert scalar(db,"SELECT count(*) FROM pkr_game_invite_access")==0
    fails(lambda:approve(db,"limited","guest","otherhost"))
    approve(db,"limited","guest")
    fails(lambda:approve(db,"limited","wrong"))
    assert scalar(db,"SELECT count(*) FROM pkr_game_invite_access WHERE game_id='game' AND user_id='guest'")==1
    assert scalar(db,"SELECT count(*) FROM event_members WHERE event_id='club' AND user_id='guest'")==0
    issue(db,"personal",audience="account",recipient="member")
    fails(lambda:claim(db,"personal","wrong","accepted"))
    claim(db,"personal","member","accepted")
    issue(db,"email",scope="both",game="game2",audience="email",email="wrong@example.invalid")
    fails(lambda:claim(db,"email","guest"))
    claim(db,"email","wrong");approve(db,"email","wrong")
    assert scalar(db,"SELECT count(*) FROM event_members WHERE event_id='club' AND user_id='wrong' AND role='member'")==1
    issue(db,"expired",expires=1);fails(lambda:claim(db,"expired","extra"))
    issue(db,"revoked");db.execute("UPDATE pkr_invitations SET revoked_at=unixepoch() WHERE id='revoked'")
    fails(lambda:claim(db,"revoked","extra"))
    issue(db,"phone",phone="lookup-one",audience="phone")
    db.execute("INSERT INTO pkr_invitation_phone_claims(invitation_id,device_hash,account_id,phone_lookup,requested_name,recovery,status) VALUES('phone','devicehash','newphone','lookup-one','New Player',0,'pending')")
    assert scalar(db,"SELECT count(*) FROM users WHERE id='newphone'")==0
    fails(lambda:db.execute("UPDATE pkr_invitation_phone_claims SET status='approved',decided_by='otherhost' WHERE invitation_id='phone'"))
    db.execute("UPDATE pkr_invitation_phone_claims SET status='approved',decided_by='host' WHERE invitation_id='phone'")
    db.execute("UPDATE pkr_invitation_phone_claims SET status='completed',completed_at=unixepoch() WHERE invitation_id='phone'")
    assert scalar(db,"SELECT count(*) FROM users WHERE id='newphone'")==1
    assert scalar(db,"SELECT count(*) FROM pkr_game_invite_access WHERE user_id='newphone' AND game_id='game'")==1
    assert scalar(db,"SELECT count(*) FROM event_members WHERE user_id='newphone'")==0
    issue(db,"recover",scope="club",game=None,phone="lookup-one",audience="phone",recipient="newphone")
    db.execute("INSERT INTO pkr_invitation_phone_claims(invitation_id,device_hash,account_id,phone_lookup,requested_name,recovery,status) VALUES('recover','devicehash2','newphone','lookup-one','New Player',1,'pending')")
    db.execute("UPDATE pkr_invitation_phone_claims SET status='approved',decided_by='host' WHERE invitation_id='recover'")
    db.execute("UPDATE pkr_invitation_phone_claims SET status='completed',completed_at=unixepoch() WHERE invitation_id='recover'")
    assert scalar(db,"SELECT count(*) FROM users WHERE id='newphone'")==1
    assert scalar(db,"SELECT count(*) FROM event_members WHERE user_id='newphone' AND event_id='club'")==1
    issue(db,"google",phone="lookup-two",audience="phone",recipient="member")
    fails(lambda:db.execute("INSERT INTO pkr_invitation_phone_claims(invitation_id,device_hash,account_id,phone_lookup,requested_name,recovery,status) VALUES('google','devicehash3','member','lookup-two','Member',1,'pending')"))
    rsvp(db,"game","guest","r1",1);rsvp(db,"game","member","r2")
    assert scalar(db,"SELECT filled FROM pkr_invitation_capacity WHERE game_id='game'")==2
    fails(lambda:rsvp(db,"game","wrong","r3"))
    fails(lambda:db.execute("INSERT INTO game_players(game_id,user_id,display_name,seat_number) VALUES('game','wrong','guest',1)"))
    db.execute("UPDATE game_rsvp_guests SET status='no',arrival_option='not-coming',choice_value='maybe',seat_number=NULL WHERE id='r1'")
    rsvp(db,"game","wrong","r3",1)
    assert scalar(db,"SELECT filled FROM pkr_invitation_capacity WHERE game_id='game'")==2
    db.execute("DELETE FROM event_members WHERE event_id='club' AND user_id='member'")
    assert scalar(db,"SELECT status FROM game_rsvp_guests WHERE id='r2'")=="no"
    assert scalar(db,"SELECT filled FROM pkr_invitation_capacity WHERE game_id='game'")==1
    assert scalar(db,"SELECT count(*) FROM settlements")==0 and scalar(db,"SELECT count(*) FROM settlement_transfers")==0
    db.commit()
    barrier=threading.Barrier(2); outcomes=[]
    def race(u):
        c=sqlite3.connect(path,timeout=10);c.execute("PRAGMA foreign_keys=ON");barrier.wait()
        try:
            c.execute("BEGIN IMMEDIATE");rsvp(c,"race",u,"race-"+u);c.commit();outcomes.append("accepted")
        except sqlite3.IntegrityError:c.rollback();outcomes.append("rejected")
        finally:c.close()
    threads=[threading.Thread(target=race,args=(u,)) for u in ["host","wrong"]]
    for t in threads:t.start()
    for t in threads:t.join()
    assert sorted(outcomes)==["accepted","rejected"],outcomes
    assert scalar(db,"SELECT filled FROM pkr_invitation_capacity WHERE game_id='race'")==1
    assert scalar(db,"SELECT count(*) FROM game_rsvp_member_links WHERE game_id='race'")==1
    db.close()
print("PASS: actual migration, scope, approvals, recipient binding, expiry, revocation, recovery, capacity, identity, concurrent unassigned RSVPs and untouched settlement records")

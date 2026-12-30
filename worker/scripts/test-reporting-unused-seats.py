"""Run the exact reporting SELECT in disposable SQLite; no live DB or secrets."""
import json,re,sqlite3
from pathlib import Path
src=(Path(__file__).resolve().parents[1]/'src/reporting-unused-seats.ts').read_text()
expr=src.split('export const REPORTING_UNUSED_SQL = ',1)[1].split(';\n',1)[0]
sql=''.join(json.loads(x) for x in re.findall(r'"(?:[^"\\]|\\.)*"',expr))
db=sqlite3.connect(':memory:')
db.executescript("""
CREATE TABLE games(id TEXT,event_id TEXT,status TEXT,results_token TEXT);
CREATE TABLE game_players(game_id TEXT,user_id TEXT,buy_ins INTEGER,buy_in_total INTEGER,cashout INTEGER,net INTEGER,settled_at INTEGER);
CREATE TABLE game_financial_audit(game_id TEXT,user_id TEXT);
CREATE TABLE settlements(id TEXT,game_id TEXT,payload_json TEXT);
CREATE TABLE settlement_transfers(game_id TEXT,from_user TEXT,to_user TEXT,amount INTEGER);
CREATE TABLE tournament_state(game_id TEXT);
CREATE TABLE pkr_historical_imports(game_id TEXT);
CREATE TABLE hands(game_id TEXT);
INSERT INTO games VALUES('g','room','settled','token'),('foreign','other','settled','t'),('active','room','active','t'),('tour','room','settled','t'),('imported','room','settled','t'),('hands','room','settled','t'),('complete','room','settled','t');
INSERT INTO game_players SELECT id,'unused',0,0,NULL,NULL,NULL FROM games WHERE id!='complete';
INSERT INTO game_players VALUES('g','a',1,100,200,100,42),('g','b',1,100,0,-100,42),('complete','a',1,100,100,0,42);
INSERT INTO settlements VALUES('s','g','{}');
INSERT INTO settlement_transfers VALUES('g','b','a',100);
INSERT INTO tournament_state VALUES('tour');
INSERT INTO pkr_historical_imports VALUES('imported');
INSERT INTO hands VALUES('hands');
""")
def select(room,game=None):return db.execute(sql,(room,game,game)).fetchall()
before=db.total_changes
rows=select('room')
assert len(rows)==1 and rows[0][0]=='g'
assert len(json.loads(rows[0][2]))==3
assert len(json.loads(rows[0][3]))==1
assert len(json.loads(rows[0][4]))==1
assert select('room','g')==rows and select('room','foreign')==[]
assert select('other')[0][0]=='foreign'
assert db.total_changes==before
db.execute("INSERT INTO game_financial_audit VALUES('g','unused')")
assert next(x for x in json.loads(select('room')[0][2]) if x['user_id']=='unused')['audit_exists']==1
print('PASS exact reporting SELECT, club/game isolation, conservative exclusions and audit evidence; no writes')

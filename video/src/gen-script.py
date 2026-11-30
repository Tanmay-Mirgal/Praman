"""Generates the v2 (~2:10) script.json from the 8-minute draft (script.v1-8min.json): new narration, short actions."""
import json, os

root = os.path.join(os.path.dirname(__file__), "..")
old = json.load(open(os.path.join(root, "script.v1-8min.json")))
by = {s["id"]: s for s in old["scenes"]}
solution = [a for a in by["s09"]["actions"] if a["type"] == "editor"][0]["text"]


def sc(id, kind, role, narr, lt, actions=None, **kw):
    d = {"id": id, "kind": kind, "role": role, "narration": narr, "lowerThird": lt, "actions": actions or []}
    d.update(kw)
    return d


S = []
def card(i,n,lt,cards): S.append(sc(i,"card","none",n,lt,cards=cards))
card("s01","Hello there! We are Team Coding Gurus, and this is Praman.",{"title":"Team Coding Gurus","label":"PRESENTING PRAMAN"},["Hello there!","We are Team Coding Gurus","Presenting Praman"])
card("s02","Campus placements are broken: unverified resumes, manual shortlisting, unprepared students.",{"title":"Problem statement","label":"THE PROBLEM"},["Unverified resume claims","Manual shortlisting","Unprepared students","Problem"])
card("s03","Our solution: Praman. Verified skills for students, reviewed automation for officers.",{"title":"Praman","label":"THE SOLUTION"},["Verified skills","Reviewed automation","Real practice","Solution"])
H=lambda ms:{"type":"hold","ms":ms}
S.append(sc("s04","browser","none","One platform, two roles.",{"title":"One platform, two roles","label":"PRAMAN"},[{"type":"goto","url":"/"},H(1500),{"type":"scroll","by":300},H(800)],anon=True))
S.append(sc("s05","browser","student","Students get a command centre: readiness, verified skills, drives and the next best action.",{"title":"Student dashboard","label":"STUDENT PORTAL"},[{"type":"goto","url":"/dashboard"},H(3000),{"type":"scroll","by":450},H(2500)]))
S.append(sc("s06","browser","student","Every skill has a trust tier, and proofs expire yearly. Open any proof, or request an officer sign-off.",{"title":"Verified skills","label":"STUDENT PORTAL · TRUST TIERS"},[{"type":"goto","url":"/student/skills"},H(2200),{"type":"scroll","by":700},H(600),{"type":"click","selector":"text={{verifiedSkill}} >> nth=-1"},H(3000),{"type":"key","key":"Escape"},{"type":"click","selector":"text={{claimedSkill}} >> nth=-1"},H(1200),{"type":"click","text":"Request sign-off"},H(1200),{"type":"click","text":"Send request"},H(1800)]))
S.append(sc("s07","browser","student","A roadmap of repo backed milestones, and a public proof link for recruiters.",{"title":"Roadmap and proof link","label":"STUDENT PORTAL"},[{"type":"goto","url":"/student/roadmap"},H(2200),{"type":"scroll","by":400},H(600),{"type":"goto","url":"{{proofLink}}"},H(3000)]))
S.append(sc("s08","browser","student","Target companies show the exact skill gap.",{"title":"Target companies","label":"STUDENT PORTAL"},[{"type":"goto","url":"/student/targets"},H(2000),{"type":"scroll","by":350},H(1500)]))
S.append(sc("s09","browser","student","Drives explain eligibility rule by rule, with a ten minute qualifier and academic appeals.",{"title":"Drives and appeals","label":"STUDENT PORTAL"},[a for a in by["s07"]["actions"][2:]] if False else [{"type":"goto","url":"/student/drives"},{"type":"click","text":"Almost eligible"},H(1500),{"type":"click","text":"Qualifier"},H(2000),{"type":"click","text":"Not now"},{"type":"click","text":"All drives"},H(800),{"type":"click","text":"Appeal to your placement officer"},H(2500),{"type":"key","key":"Escape"}]))
S.append(sc("s10","browser","student","Then the AI mock interview. Round one, aptitude, on a live timer;",{"title":"AI mock interview","label":"ROUND 1 · APTITUDE"},[{"type":"goto","url":"/student/practice/{{sessionId}}/aptitude"},H(1800),{"type":"key","key":"2"},H(700),{"type":"key","key":"ArrowRight"},{"type":"key","key":"3"},H(900)]))
S.append(sc("s11","browser","student","round two, machine coding, run in a secure sandbox;",{"title":"Machine coding","label":"ROUND 2 · CODE EXECUTION"},[{"type":"goto","url":"/student/practice/{{sessionId}}/coding"},H(1200),{"type":"editor","text":"{{solution}}"},H(800),{"type":"click","text":"Run"},H(3200),{"type":"click","text":"Test results"},H(2200)]))
S.append(sc("s12","browser","student","round three, a live voice interview with a three D interviewer. Listen.",{"title":"Live voice interview","label":"ROUND 3 · 3D AI INTERVIEWER"},by["s10"]["actions"],headed=True,scaleHolds=False,recordSec=100))
S.append(sc("s13","browser","student","Hi, I'm Alex Morgan. Walk me through how you designed the backend for your latest project.",{"title":"Alex Morgan","label":"AI INTERVIEWER"},[],headed=True,voice="en-US-AndrewNeural",rate="+0%",speaker="interviewer",minSec=5.5))
S.append(sc("s14","browser","student","Then a rubric report and a score trend, built from real evidence.",{"title":"Report and history","label":"PRACTICE · RUBRIC REPORT"},by["s11"]["actions"]))
S.append(sc("s15","browser","officer","Now the officer. One overview shows live drives, applicants and what needs attention.",{"title":"Officer overview","label":"OFFICER PORTAL"},[{"type":"goto","url":"/officer"},H(3000),{"type":"scroll","by":450},H(1500)]))
S.append(sc("s16","browser","officer","Paste a job description, and Praman builds the skill and academic rules itself.",{"title":"Create drive from a JD","label":"OFFICER PORTAL · AUTOMATION"},[{"type":"goto","url":"/officer/drives/new"},H(600),{"type":"type","selector":"input >> nth=0","text":"Northwind Labs"},{"type":"type","selector":"input >> nth=1","text":"Backend Engineer"},{"type":"paste","selector":"textarea >> nth=0","text":"Northwind Labs is hiring a Backend Engineer. You will build REST APIs in Node.js and TypeScript, design PostgreSQL schemas, and ship containerised services with Docker. Good to have: AWS, GraphQL, CI/CD. Minimum CGPA 7.0, no active backlogs."},{"type":"paste","selector":"input[type=date]","text":"2027-03-15"},H(900),{"type":"click","text":"Read must-have"},{"type":"wait","selector":"text=2. Review the criteria","timeoutMs":25000},H(1300),{"type":"scroll","by":520},H(2800)],minSec=9.5))
S.append(sc("s17","browser","officer","Applicants arrive pre sorted by verified skills and confirmed grades. Open any proof, review, approve in one click. Emails queue and send themselves, and appeals land right here.",{"title":"Human-controlled shortlisting","label":"OFFICER PORTAL · DRIVE DETAIL"},[{"type":"goto","url":"/officer/drives/{{driveId}}"},H(1800),{"type":"click","selector":"li button.text-left"},{"type":"wait","selector":"[role=dialog] >> text=Academics","timeoutMs":15000},H(2600),{"type":"key","key":"Escape"},{"type":"click","text":"Approve top 5"},{"type":"wait","selector":"text=Subject","timeoutMs":15000},H(2400),{"type":"click","text":"Confirm Approval & Queue Emails"},H(1500),{"type":"key","key":"Escape"},{"type":"scroll","by":1500},H(1200),{"type":"goto","url":"/officer/drives/{{appealDriveId}}"},{"type":"scroll","by":700},H(1500)]))
S.append(sc("s18","browser","officer","Sign offs verify skills with a name on record.",{"title":"Sign-off queue","label":"OFFICER PORTAL"},by["s14"]["actions"]))
S.append(sc("s19","browser","officer","The cohort heatmap shows skill gaps against industry demand, so interventions start before the season.",{"title":"Cohort analytics","label":"OFFICER PORTAL"},by["s15"]["actions"]))
S.append(sc("s20","card","none","Every college isolated, every decision audited. Praman: proof before placement. Thank you, Team Coding Gurus.",{"title":"Praman","label":"PROOF BEFORE PLACEMENT"},cards=["Multi-college isolation","Tamper-evident audit trail","Praman"],minSec=10.4))

old["scenes"] = S
old["rate"] = "+12%"
json.dump(old, open(os.path.join(root, "script.json"), "w"), indent=2)
print("words", sum(len(s["narration"].split()) for s in S))

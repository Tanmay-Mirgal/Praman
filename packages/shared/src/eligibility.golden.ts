// Outputs of evaluateEligibility captured before its academic rules moved to academics.ts. Must never change.
export const ELIGIBILITY_GOLDEN = [
  {
    "verdict": "eligible",
    "reasons": [
      {
        "ruleId": "min_cgpa",
        "label": "CGPA of at least 7.5",
        "status": "met",
        "message": "Met: your confirmed CGPA is 8."
      },
      {
        "ruleId": "max_backlogs",
        "label": "No active backlogs",
        "status": "met",
        "message": "Met: your confirmed backlog count is 0."
      },
      {
        "ruleId": "required_skills",
        "label": "All required skills: React",
        "status": "met",
        "message": "Met: your profile lists all 1 required skills."
      }
    ],
    "required": [
      {
        "skill": "React",
        "matched": true,
        "status": "verified"
      }
    ],
    "preferred": [
      {
        "skill": "Docker",
        "matched": false,
        "status": null
      }
    ],
    "summary": "You meet every published requirement."
  },
  {
    "verdict": "not_eligible",
    "reasons": [
      {
        "ruleId": "min_cgpa",
        "label": "CGPA of at least 8",
        "status": "not_met",
        "message": "Not met: this drive needs a CGPA of 8 and your confirmed CGPA is 7."
      },
      {
        "ruleId": "max_backlogs",
        "label": "At most 1 active backlog(s)",
        "status": "not_met",
        "message": "Not met: the limit is 1 and your confirmed backlog count is 3."
      }
    ],
    "required": [],
    "preferred": [],
    "summary": "this drive needs a CGPA of 8 and your confirmed CGPA is 7. the limit is 1 and your confirmed backlog count is 3."
  },
  {
    "verdict": "not_eligible",
    "reasons": [
      {
        "ruleId": "min_cgpa",
        "label": "CGPA of at least 8",
        "status": "needs_confirmation",
        "message": "Needs confirmation: you entered 8.2, but your placement officer has not confirmed your CGPA yet."
      },
      {
        "ruleId": "max_backlogs",
        "label": "No active backlogs",
        "status": "needs_confirmation",
        "message": "Needs confirmation: your backlog count has not been confirmed by your placement officer."
      },
      {
        "ruleId": "required_skills",
        "label": "All required skills: SQL, Git",
        "status": "not_met",
        "message": "Not met: you have 1 of 2 required skills. Missing: Git. Add them to your profile if you have them."
      }
    ],
    "required": [
      {
        "skill": "SQL",
        "matched": true,
        "status": "self_declared"
      },
      {
        "skill": "Git",
        "matched": false,
        "status": null
      }
    ],
    "preferred": [],
    "summary": "you have 1 of 2 required skills. Missing: Git. Add them to your profile if you have them."
  },
  {
    "verdict": "not_eligible",
    "reasons": [
      {
        "ruleId": "required_skills",
        "label": "All required skills: Python",
        "status": "not_met",
        "message": "Not met: you have 0 of 1 required skills. Missing: Python. Add them to your profile if you have them."
      }
    ],
    "required": [
      {
        "skill": "Python",
        "matched": false,
        "status": null
      }
    ],
    "preferred": [],
    "summary": "you have 0 of 1 required skills. Missing: Python. Add them to your profile if you have them."
  }
] as const;

"""Bench for possible candidates when titles mislead (made up): niche
technology roles where the work in the CV, not the title, says who fits.
Each job has someone with an odd title doing exactly its work, and someone
with the job's own title doing other work. Used by test_meaning_scope.py.
"""

# (id, [(title, start, end or None)], what they did, families)
# fmt: off
C = [
    # --- DevSecOps
    ("d1", [("Platform Reliability Lead - Trust", 2022, None), ("Systems Engineer", 2018, 2022)],
     "Runs the CI/CD security gates for 40 teams: SAST, dependency and container image scanning in GitLab pipelines. Owns HashiCorp Vault and the AWS IAM access reviews.",
     ["sec.devsecops"]),
    ("d2", [("Engineer III, Developer Productivity", 2021, None)],
     "Added Snyk and Trivy scanning to every build, wrote OPA policies for Kubernetes admission and automated secrets rotation.",
     ["sec.devsecops"]),
    ("d3", [("DevSecOps Engineer", 2023, None), ("System Administrator", 2017, 2023)],
     "Maintains on-premise Jenkins build servers and patches Windows servers monthly; no cloud.",
     ["devops.onprem"]),
    ("d4", [("DevOps Engineer", 2021, None)],
     "Terraform for AWS, Kubernetes clusters, ArgoCD deployments and Prometheus monitoring.",
     ["devops.cloud"]),
    ("d5", [("Security Analyst, SOC", 2022, None)],
     "Monitors SIEM alerts in Splunk and triages security incidents on shift.",
     ["sec.soc"]),
    # --- Data science
    ("s1", [("Insights Alchemist", 2022, None), ("Analyst", 2019, 2022)],
     "Built gradient boosting churn models in Python with pandas and scikit-learn, deployed them with MLflow, and ran A/B tests on pricing.",
     ["ds"]),
    ("s2", [("Quant, Growth", 2021, None)],
     "Credit risk scoring models with logistic regression and XGBoost; built the feature store and explained models to the risk committee.",
     ["ds"]),
    ("s3", [("Data Scientist", 2022, None)],
     "Builds Power BI dashboards and monthly Excel sales reports from SQL queries.",
     ["data.analyst"]),
    ("s4", [("Machine Learning Engineer", 2022, None)],
     "Deploys and monitors recommendation models in production; feature pipelines in Spark.",
     ["ds.mle"]),
    ("s5", [("Scientist, R&D Laboratory", 2020, None)],
     "Chemistry experiments and HPLC analysis of samples for a pharmaceutical lab.",
     ["lab"]),
    # --- SAP finance
    ("e1", [("Finance Systems Lead", 2021, None), ("Senior Accountant", 2016, 2021)],
     "Configured SAP FI and CO: general ledger, AP, AR, asset accounting and cost centres; led the S/4HANA conversion blueprint workshops.",
     ["erp.sap.fico"]),
    ("e2", [("Senior Associate, Digital Core", 2022, None)],
     "S/4HANA Finance migration: CO-PA and profit centre configuration, month-end close support in SAP.",
     ["erp.sap.fico"]),
    ("e3", [("SAP Consultant", 2020, None)],
     "SAP MM and SD configuration: purchasing, inventory, sales orders and pricing.",
     ["erp.sap.logistics"]),
    ("e4", [("Finance Manager", 2019, None)],
     "Month-end closing, budgets and forecasts; uses SAP as a user for reports.",
     ["fin.mgr"]),
    # --- Penetration testing
    ("p1", [("Red Team Operator", 2022, None)],
     "External and internal penetration tests, Active Directory attacks and phishing simulations; writes findings reports with Burp Suite and Cobalt Strike.",
     ["sec.offensive"]),
    ("p2", [("Security Consultant", 2021, None)],
     "Web and mobile application penetration testing against the OWASP Top 10 for banks.",
     ["sec.offensive"]),
    ("p3", [("Penetration Tester", 2023, None)],
     "Runs Nessus vulnerability scans and writes ISO 27001 compliance reports; no manual testing.",
     ["sec.grc"]),
    # --- Others in the database
    ("o1", [("Software Engineer (Backend)", 2021, None)],
     "Builds Go APIs and microservices on PostgreSQL.",
     ["sw.backend"]),
    ("o2", [("Accounts Executive", 2020, None)],
     "Full set of accounts, bank reconciliations and SST returns.",
     ["fin.acc"]),
    ("o3", [("Talent Acquisition Specialist", 2021, None)],
     "Hires software engineers: sourcing, interviews and offers.",
     ["rec"]),
]

# (title, needs, who is right (2) or fair (1), those with odd titles who must be near the top)
JOBS = [
    ("Senior DevSecOps Engineer",
     ["Build security checks into CI/CD pipelines: SAST, dependency and container scanning",
      "Manage secrets with HashiCorp Vault and cloud IAM",
      "Harden Kubernetes clusters and write policy as code"],
     {"sec.devsecops": 2, "devops": 1}, ["d1", "d2"]),
    ("Data Scientist",
     ["Build machine learning models for churn and credit risk",
      "Python, pandas and scikit-learn; deploy models to production",
      "Design A/B tests and explain results to business teams"],
     {"ds": 2, "data.analyst": 1}, ["s1", "s2"]),
    ("SAP FICO Consultant",
     ["Configure SAP FI and CO modules",
      "Lead S/4HANA migration and finance blueprint workshops",
      "Support month-end close in SAP"],
     {"erp.sap.fico": 2, "erp": 1}, ["e1", "e2"]),
    ("Penetration Tester",
     ["Manual web, mobile and network penetration testing",
      "Active Directory attacks and red team exercises",
      "Write findings reports for clients"],
     {"sec.offensive": 2, "sec": 1}, ["p1", "p2"]),
]
# fmt: on

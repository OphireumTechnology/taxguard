# 9. How a finding is handled

Detected, investigated, confirmed, recommended, **approved**, repaired, tested, **verified**, reported.

| Rule | How it is kept |
| --- | --- |
| One number for each finding | The same fault is one finding, also when two diagnoses run at once |
| Approve and verify | Another administrator than the one who recommended or repaired. The database refuses the same person |
| Verify | Only after a new measurement no longer finds the fault |
| False alarm | Needs a second person. Other evidence opens it again |
| History | Can only grow. Not even the owner of the tables can change it |
| A fault that comes back | Opens again, without its old approval |
| Personal data | Notes with a taxpayer number are refused |

## Who may repair

| Kind | Who |
| --- | --- |
| Generated files in a development copy (DAG08-02) | The tool, after approval. It takes everything back if its own check fails |
| Everything else: database, rights, money, tax | Only people |

The tool never commits, pushes or connects to a database.

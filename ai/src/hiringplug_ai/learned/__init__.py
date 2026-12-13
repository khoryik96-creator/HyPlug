"""The CV reader learns from corrections (1.194.0).

Recruiters' corrections (and the values they kept) on reviewed CVs, from
every company on the server, teach a small scorer which of the reader's own
values to give for the name, email, phone, location, nationality, country
of residence and the pass that makes a work authorization. Go gathers the
examples and sends them in batches (cv_reader.features): this worker reads
each CV with the same rules and sends back numbers only (features.py); Go
sends them all back to be fitted (cv_reader.fit, train.py) and keeps the
weights, numbers only, for the whole server. Each CV reading then brings
the weights (model.py) and the reader picks with them (parsing/pick.py).
"""

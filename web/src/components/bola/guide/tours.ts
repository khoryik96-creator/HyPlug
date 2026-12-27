// The tutorials Bola flies through (1.266.0), for what recruiters ask most.
// Each step names things as the screen does (tours.test.ts fails when a name
// is no longer in the app). Bola opens pages, tabs and forms by itself; what
// sends, saves, formats or deletes it only points at. A tutorial's words say
// which questions it answers: one of every group must be in the question.
import type { WrittenTour } from "./guideTypes";
import { CALL_TOURS } from "./toursCalls";
import { CANDIDATE_TOURS } from "./toursCandidates";
import { CV_TOURS } from "./toursCvs";
import { FIELD_TOURS } from "./toursFields";
import { FIND_TOURS } from "./toursFind";
import { IMPORT_TOURS } from "./toursImport";
import { MORE_TOURS } from "./toursMore";
import { RECORD_TOURS } from "./toursRecords";
import { WORK_TOURS } from "./toursWork";

export const TOURS: readonly WrittenTour[] = [...CV_TOURS, ...CANDIDATE_TOURS, ...FIND_TOURS, ...RECORD_TOURS, ...WORK_TOURS, ...CALL_TOURS, ...FIELD_TOURS, ...MORE_TOURS, ...IMPORT_TOURS];

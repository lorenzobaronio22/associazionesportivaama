/**
 * The response shapes, declared once in the domain layer and re-exported here,
 * so a page reads the API calls and their types from the same seam. Types
 * only: nothing from worker/ reaches the browser bundle.
 */
export type {
  Activity,
  CardNumerator,
  Edition,
  EditionLink,
  EditionView,
  Member,
  Participation,
  ParticipationView,
  Service,
} from "../../../api/worker/domain/wire";

-- Draft proposals never participate in member reads. Approval is one atomic transition.
ALTER TABLE lesson_material ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
CREATE TRIGGER lesson_material_revision AFTER UPDATE ON lesson_material
WHEN NEW.revision=OLD.revision BEGIN
 UPDATE lesson_material SET revision=OLD.revision+1 WHERE video_id=NEW.video_id;
END;
CREATE TABLE creator_drafts (
 id TEXT PRIMARY KEY,
 network_id TEXT NOT NULL REFERENCES networks(id),
 actor TEXT NOT NULL,
 request_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('lesson','path')),
 target_id TEXT NOT NULL,
 base_revision INTEGER NOT NULL CHECK(base_revision>=0),
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 approval_token TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','cancelled')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(network_id,actor,request_id)
);
CREATE TRIGGER creator_draft_approve BEFORE UPDATE OF status ON creator_drafts
WHEN OLD.status='pending' AND NEW.status='approved' BEGIN
 SELECT CASE WHEN OLD.kind='lesson' AND (
  NOT EXISTS(SELECT 1 FROM videos WHERE id=OLD.target_id AND network_id=OLD.network_id)
  OR COALESCE((SELECT revision FROM lesson_material WHERE video_id=OLD.target_id AND network_id=OLD.network_id),0)<>OLD.base_revision
 ) THEN RAISE(ABORT,'draft_stale') END;
 SELECT CASE WHEN OLD.kind='path' AND (
  COALESCE((SELECT revision FROM learning_paths WHERE id=OLD.target_id AND network_id=OLD.network_id),0)<>OLD.base_revision
  OR EXISTS(SELECT 1 FROM learning_paths WHERE id=OLD.target_id AND network_id<>OLD.network_id)
  OR (OLD.base_revision=0 AND (SELECT COUNT(*) FROM learning_paths WHERE network_id=OLD.network_id)>=50)
 ) THEN RAISE(ABORT,'draft_stale') END;
 SELECT CASE WHEN OLD.kind='lesson' AND json_extract(OLD.payload,'$.release_id') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM asset_releases WHERE id=json_extract(OLD.payload,'$.release_id') AND network_id=OLD.network_id) THEN RAISE(ABORT,'draft_stale') END;
 SELECT CASE WHEN OLD.kind='path' AND EXISTS(SELECT 1 FROM json_each(OLD.payload,'$.lesson_ids') j LEFT JOIN videos v ON v.id=j.value AND v.network_id=OLD.network_id WHERE v.id IS NULL OR (json_extract(OLD.payload,'$.visibility')='published' AND (v.visibility<>'published' OR v.ingest_status<>'ready' OR v.access NOT IN ('members','public')))) THEN RAISE(ABORT,'draft_stale') END;
 INSERT INTO lesson_material(video_id,network_id,outcome,prerequisites,tools,transcript,practice,release_id)
 SELECT OLD.target_id,OLD.network_id,json_extract(OLD.payload,'$.outcome'),json_extract(OLD.payload,'$.prerequisites'),json_extract(OLD.payload,'$.tools'),json_extract(OLD.payload,'$.transcript'),json_extract(OLD.payload,'$.practice'),json_extract(OLD.payload,'$.release_id') WHERE OLD.kind='lesson'
 ON CONFLICT(video_id) DO UPDATE SET outcome=excluded.outcome,prerequisites=excluded.prerequisites,tools=excluded.tools,transcript=excluded.transcript,practice=excluded.practice,release_id=excluded.release_id,revision=lesson_material.revision+1,updated_at=CURRENT_TIMESTAMP;
 INSERT INTO learning_paths(id,network_id,title,outcome,prerequisites,estimated_minutes,lesson_ids,visibility)
 SELECT OLD.target_id,OLD.network_id,json_extract(OLD.payload,'$.title'),json_extract(OLD.payload,'$.outcome'),json_extract(OLD.payload,'$.prerequisites'),json_extract(OLD.payload,'$.estimated_minutes'),json_extract(OLD.payload,'$.lesson_ids'),json_extract(OLD.payload,'$.visibility') WHERE OLD.kind='path'
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,outcome=excluded.outcome,prerequisites=excluded.prerequisites,estimated_minutes=excluded.estimated_minutes,lesson_ids=excluded.lesson_ids,visibility=excluded.visibility,revision=learning_paths.revision+1,updated_at=CURRENT_TIMESTAMP;
 INSERT INTO receipts(id,actor,action,target,network_id) VALUES(NEW.id,OLD.actor,'creator_draft.approved',OLD.target_id,OLD.network_id);
END;

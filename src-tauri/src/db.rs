use crate::models::{
    CategoryStat, DailyStat, DashboardStats, HistoryBatch, HistoryOperation,
};
use chrono::{Duration, Local};
use rusqlite::{params, Connection};
use std::path::Path;
use std::sync::Mutex;

pub struct HistoryDb {
    conn: Mutex<Connection>,
}

impl HistoryDb {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed creating DB dir: {}", e))?;
        }
        let conn = Connection::open(path)
            .map_err(|e| format!("Failed opening SQLite DB '{}': {}", path.display(), e))?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;

            CREATE TABLE IF NOT EXISTS batches (
                id TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                trigger TEXT NOT NULL,
                total_files INTEGER NOT NULL DEFAULT 0,
                total_bytes INTEGER NOT NULL DEFAULT 0,
                undone INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS operations (
                id TEXT PRIMARY KEY,
                batch_id TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                rule_id TEXT NOT NULL,
                rule_name TEXT NOT NULL,
                rule_color TEXT NOT NULL,
                action TEXT NOT NULL,
                source_path TEXT NOT NULL,
                destination_path TEXT,
                file_name TEXT NOT NULL,
                file_size INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                message TEXT,
                undone INTEGER NOT NULL DEFAULT 0,
                content_hash TEXT,
                FOREIGN KEY(batch_id) REFERENCES batches(id)
            );

            CREATE INDEX IF NOT EXISTS idx_ops_timestamp ON operations(timestamp DESC);
            CREATE INDEX IF NOT EXISTS idx_ops_batch ON operations(batch_id);
            CREATE INDEX IF NOT EXISTS idx_ops_rule ON operations(rule_name);
            ",
        )
        .map_err(|e| format!("Failed initializing SQLite schema: {}", e))?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn record_batch(
        &self,
        batch_id: &str,
        created_at: &str,
        trigger: &str,
        total_files: usize,
        total_bytes: u64,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO batches (id, created_at, trigger, total_files, total_bytes, undone)
             VALUES (?1, ?2, ?3, ?4, ?5, 0)",
            params![
                batch_id,
                created_at,
                trigger,
                total_files as i64,
                total_bytes as i64
            ],
        )
        .map_err(|e| format!("Failed recording batch: {}", e))?;
        Ok(())
    }

    pub fn record_operation(
        &self,
        op: &HistoryOperation,
        content_hash: Option<&str>,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO operations (
                id, batch_id, timestamp, rule_id, rule_name, rule_color, action,
                source_path, destination_path, file_name, file_size, status, message, undone, content_hash
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                op.id,
                op.batch_id,
                op.timestamp,
                op.rule_id,
                op.rule_name,
                op.rule_color,
                op.action,
                op.source_path,
                op.destination_path,
                op.file_name,
                op.file_size as i64,
                op.status,
                op.message,
                if op.undone { 1 } else { 0 },
                content_hash,
            ],
        )
        .map_err(|e| format!("Failed recording operation: {}", e))?;
        Ok(())
    }

    pub fn get_operation(&self, op_id: &str) -> Result<Option<HistoryOperation>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, batch_id, timestamp, rule_id, rule_name, rule_color, action,
                        source_path, destination_path, file_name, file_size, status, message, undone
                 FROM operations WHERE id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let mut rows = stmt
            .query_map(params![op_id], row_to_operation)
            .map_err(|e| e.to_string())?;

        match rows.next() {
            Some(Ok(op)) => Ok(Some(op)),
            Some(Err(e)) => Err(e.to_string()),
            None => Ok(None),
        }
    }

    pub fn get_batch_operations(&self, batch_id: &str) -> Result<Vec<HistoryOperation>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, batch_id, timestamp, rule_id, rule_name, rule_color, action,
                        source_path, destination_path, file_name, file_size, status, message, undone
                 FROM operations WHERE batch_id = ?1 ORDER BY timestamp DESC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![batch_id], row_to_operation)
            .map_err(|e| e.to_string())?;

        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn mark_operation_undone(&self, op_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("UPDATE operations SET undone = 1 WHERE id = ?1", params![op_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn mark_batch_undone(&self, batch_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("UPDATE batches SET undone = 1 WHERE id = ?1", params![batch_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn query_operations(
        &self,
        search: Option<&str>,
        rule_name: Option<&str>,
        status: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<HistoryOperation>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;

        let search_like = search
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("%{}%", s.to_lowercase()));
        let rule_filter = rule_name.map(str::trim).filter(|s| !s.is_empty());
        let status_filter = status.map(str::trim).filter(|s| !s.is_empty());

        let mut stmt = conn
            .prepare(
                "SELECT id, batch_id, timestamp, rule_id, rule_name, rule_color, action,
                        source_path, destination_path, file_name, file_size, status, message, undone
                 FROM operations
                 WHERE (?1 IS NULL OR lower(file_name) LIKE ?1 OR lower(source_path) LIKE ?1 OR lower(COALESCE(destination_path, '')) LIKE ?1 OR lower(rule_name) LIKE ?1)
                   AND (?2 IS NULL OR rule_name = ?2)
                   AND (?3 IS NULL OR status = ?3)
                 ORDER BY timestamp DESC
                 LIMIT ?4 OFFSET ?5",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(
                params![
                    search_like,
                    rule_filter,
                    status_filter,
                    limit as i64,
                    offset as i64
                ],
                row_to_operation,
            )
            .map_err(|e| e.to_string())?;

        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn query_batches(&self, limit: usize) -> Result<Vec<HistoryBatch>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, created_at, trigger, total_files, total_bytes, undone
                 FROM batches ORDER BY created_at DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![limit as i64], |r| {
                Ok(HistoryBatch {
                    id: r.get(0)?,
                    created_at: r.get(1)?,
                    trigger: r.get(2)?,
                    total_files: r.get(3)?,
                    total_bytes: r.get(4)?,
                    undone: r.get::<_, i64>(5)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;

        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn clear_history(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch("DELETE FROM operations; DELETE FROM batches;")
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_dashboard_stats(
        &self,
        active_rules: usize,
        active_folders: usize,
    ) -> Result<DashboardStats, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = Local::now();
        let today_prefix = now.format("%Y-%m-%d").to_string();
        let week_ago = (now - Duration::days(6)).format("%Y-%m-%d").to_string();

        let (total_sorted, total_bytes_organized): (i64, i64) = conn
            .query_row(
                "SELECT COUNT(*), COALESCE(SUM(file_size), 0)
                 FROM operations WHERE status = 'success' AND undone = 0",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or((0, 0));

        let sorted_today: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM operations
                 WHERE status = 'success' AND undone = 0 AND substr(timestamp, 1, 10) = ?1",
                params![today_prefix],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let sorted_last_7_days: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM operations
                 WHERE status = 'success' AND undone = 0 AND substr(timestamp, 1, 10) >= ?1",
                params![week_ago],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let duplicates_handled: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM operations
                 WHERE status = 'duplicate_skipped' OR status = 'duplicate_trashed'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let mut cat_stmt = conn
            .prepare(
                "SELECT rule_name, rule_color, COUNT(*) as cnt, COALESCE(SUM(file_size), 0) as bytes
                 FROM operations
                 WHERE status = 'success' AND undone = 0
                 GROUP BY rule_name
                 ORDER BY cnt DESC
                 LIMIT 10",
            )
            .map_err(|e| e.to_string())?;
        let categories = cat_stmt
            .query_map([], |r| {
                Ok(CategoryStat {
                    rule_name: r.get(0)?,
                    rule_color: r.get(1)?,
                    file_count: r.get(2)?,
                    total_bytes: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        // Build continuous 7-day timeline
        let mut daily_map = std::collections::HashMap::<String, (i64, i64)>::new();
        {
            let mut day_stmt = conn
                .prepare(
                    "SELECT substr(timestamp, 1, 10) as day, COUNT(*), COALESCE(SUM(file_size), 0)
                     FROM operations
                     WHERE status = 'success' AND undone = 0 AND substr(timestamp, 1, 10) >= ?1
                     GROUP BY day",
                )
                .map_err(|e| e.to_string())?;
            let rows = day_stmt
                .query_map(params![week_ago], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?))
                })
                .map_err(|e| e.to_string())?;
            for row in rows.flatten() {
                daily_map.insert(row.0, (row.1, row.2));
            }
        }
        let mut daily_activity = Vec::with_capacity(7);
        for offset_days in (0..7).rev() {
            let day_str = (now - Duration::days(offset_days))
                .format("%Y-%m-%d")
                .to_string();
            let (cnt, bytes) = daily_map.get(&day_str).copied().unwrap_or((0, 0));
            daily_activity.push(DailyStat {
                date: day_str,
                file_count: cnt,
                total_bytes: bytes,
            });
        }

        let mut recent_stmt = conn
            .prepare(
                "SELECT id, batch_id, timestamp, rule_id, rule_name, rule_color, action,
                        source_path, destination_path, file_name, file_size, status, message, undone
                 FROM operations ORDER BY timestamp DESC LIMIT 12",
            )
            .map_err(|e| e.to_string())?;
        let recent_operations = recent_stmt
            .query_map([], row_to_operation)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        Ok(DashboardStats {
            total_sorted,
            sorted_today,
            sorted_last_7_days,
            total_bytes_organized,
            duplicates_handled,
            active_rules,
            active_folders,
            categories,
            daily_activity,
            recent_operations,
        })
    }
}

fn row_to_operation(r: &rusqlite::Row<'_>) -> rusqlite::Result<HistoryOperation> {
    Ok(HistoryOperation {
        id: r.get(0)?,
        batch_id: r.get(1)?,
        timestamp: r.get(2)?,
        rule_id: r.get(3)?,
        rule_name: r.get(4)?,
        rule_color: r.get(5)?,
        action: r.get(6)?,
        source_path: r.get(7)?,
        destination_path: r.get(8)?,
        file_name: r.get(9)?,
        file_size: r.get::<_, i64>(10)?.max(0) as u64,
        status: r.get(11)?,
        message: r.get(12)?,
        undone: r.get::<_, i64>(13)? != 0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_queries_and_aggregates_operations() {
        let dir = tempfile::tempdir().unwrap();
        let db = HistoryDb::open(&dir.path().join("test.db")).unwrap();
        let ts = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
        db.record_batch("b1", &ts, "manual", 1, 4096).unwrap();
        let op = HistoryOperation {
            id: "op1".into(),
            batch_id: "b1".into(),
            timestamp: ts,
            rule_id: "r1".into(),
            rule_name: "Modeling".into(),
            rule_color: "#06b6d4".into(),
            action: "move".into(),
            source_path: "C:\\Downloads\\cube.stl".into(),
            destination_path: Some("C:\\Modeling\\cube.stl".into()),
            file_name: "cube.stl".into(),
            file_size: 4096,
            status: "success".into(),
            message: None,
            undone: false,
        };
        db.record_operation(&op, Some("abc123")).unwrap();

        let found = db.query_operations(Some("cube"), None, None, 20, 0).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].rule_name, "Modeling");

        let stats = db.get_dashboard_stats(5, 1).unwrap();
        assert_eq!(stats.total_sorted, 1);
        assert_eq!(stats.total_bytes_organized, 4096);
        assert_eq!(stats.categories[0].rule_name, "Modeling");

        db.mark_operation_undone("op1").unwrap();
        let stats_after = db.get_dashboard_stats(5, 1).unwrap();
        assert_eq!(stats_after.total_sorted, 0);
    }
}

// Isolated D1 interface emulator. Every SQL statement executes in a local SQLite DB.
export class SqliteD1{
 constructor(db){this.db=db;this.calls=[];}
 async exec(sql){this.calls.push({sql,params:[]});this.db.exec(sql);return{};}
 prepare(sql){const parent=this;let params=[];return{bind(...p){params=p;return this},async run(){parent.calls.push({sql,params:[...params]});const r=parent.db.prepare(sql).run(...params);return{success:true,meta:{changes:r.changes,rows_written:r.changes,last_row_id:Number(r.lastInsertRowid)}}},async first(){parent.calls.push({sql,params:[...params]});return parent.db.prepare(sql).get(...params)??null},async all(){parent.calls.push({sql,params:[...params]});return{success:true,results:parent.db.prepare(sql).all(...params)}}};}
}

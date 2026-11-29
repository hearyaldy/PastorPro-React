import { readFileSync, writeFileSync } from 'node:fs';
const fragment=readFileSync('firebase/church-ledger/spark.inc.rules','utf8');
for(const path of ['firebase/church-ledger/firestore.rules','firestore.rules']){
 let source=readFileSync(path,'utf8');
 const at=source.indexOf('    // Spark ledger v2:');
 if(at>=0)source=source.slice(0,at)+'  }\n}\n';
 const end=source.lastIndexOf('  }');
 source=source.slice(0,end)+fragment+source.slice(end);
 writeFileSync(path,source);
}

const fs=require("fs")
try{fs.appendFileSync('../isolated/source','marker');console.log('allowed')}catch(e){console.log(e.code)}

'use strict';
// Electron uses an isolated utility process. Use a Node child with equivalent
// message delivery to test teardown while a native inference is in flight.
process.parentPort={
  on:(_,f)=>process.on('message',data=>f({data})),
  postMessage:m=>process.send(m)
};
require(require('node:path').resolve(process.argv[2],'app/lib/vision-worker.js'));

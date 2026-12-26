const a=["profile","access","account"],f=e=>e==="profile"?"/profile":`/profile?page=${e}`;function i(e){const o=e.get("page");return a.find(r=>r===o)??"profile"}export{a as P,f as p,i as r};

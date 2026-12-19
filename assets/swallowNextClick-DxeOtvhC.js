function o(t){if(!t)return;const e=r=>{r.preventDefault(),r.stopPropagation()};t.addEventListener("click",e,{capture:!0,once:!0}),setTimeout(()=>t.removeEventListener("click",e,!0),0)}export{o as s};

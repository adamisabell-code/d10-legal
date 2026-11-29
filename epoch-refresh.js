(() => {
  function updatePortfolio(){
    const cases=[...document.querySelectorAll('article.case')];
    const byTitle=t=>cases.find(a=>a.querySelector('h3')?.textContent.trim()===t);
    const watt=byTitle('Wattkins') || byTitle('D10');
    if(watt){
      watt.querySelector('h3').textContent='Wattkins';
      const intro=watt.querySelector('.case-copy > p');
      if(intro) intro.textContent='An AI-assisted daily accountability companion built around ten small wins and Watt, a responsive animated sidekick. Formerly D10.';
      const result=watt.querySelector('.result');
      if(result) result.innerHTML='<b>From idea to iPhone:</b> designed the companion, onboarding and daily check-in; directed AI coding agents, tested iterations in TestFlight, and developed a breathing animation for Watt. Almost ship-ready; currently in TestFlight.';

      // Preserve existing embedded Wattkins screenshots until verified replacements are uploaded.
      const chips=watt.querySelector('.chips');
      if(chips) chips.innerHTML='<span class="chip">AI-assisted development</span><span class="chip">iOS / TestFlight</span><span class="chip">Companion UX</span><span class="chip">Product iteration</span>';
    }
    let stock=byTitle('Stockton');
    const inventory=byTitle('Inventory & Ordering'), build=byTitle('Build Mode'), court=byTitle('Court Planner');
    if(!stock && inventory){
      stock=document.createElement('article');stock.className='case';
      stock.innerHTML='<div class="case-grid"><div class="case-copy"><div class="index">AI · Knowledge system</div><h3>Stockton</h3><p>An AI company-knowledge assistant designed to retrieve approved answers, cite sources, and surface questions the business cannot yet answer.</p><div class="result"><b>Core workflow:</b> Ask a question → retrieve trusted knowledge → flag an unanswered question → route it for review so the business can improve its knowledge base. Validated retrieval and gap capture; later workflow elements remained in development.</div><div class="chips"><span class="chip">Applied AI</span><span class="chip">Knowledge retrieval</span><span class="chip">Supabase</span><span class="chip">Workflow design</span></div></div><div class="media-stack"><div class="frame" style="padding:28px;min-height:240px;display:flex;align-items:center;justify-content:center"><div style="width:100%;max-width:430px;font-size:14px;line-height:1.7"><div style="font-weight:700;margin-bottom:12px">Knowledge that gets smarter as the team uses it</div><div style="border:1px solid currentColor;border-radius:10px;padding:12px;margin-bottom:10px">Employee question</div><div style="text-align:center">↓</div><div style="border:1px solid currentColor;border-radius:10px;padding:12px;margin:10px 0">Approved, cited answer — or knowledge gap</div><div style="text-align:center">↓</div><div style="border:1px solid currentColor;border-radius:10px;padding:12px;margin-top:10px">Route unanswered questions for human review</div></div></div></div></div>';
      inventory.parentElement.insertBefore(stock,inventory);
    }
    if(stock){const p=stock.querySelector('.case-copy > p');if(p)p.textContent='An AI company-knowledge assistant that retrieves approved answers, cites sources and surfaces questions the business cannot yet answer.';}
    if(inventory){
      const p=inventory.querySelector('.case-copy > p');
      if(p)p.textContent='A custom inventory and purchasing system I designed and built with AI-assisted development for a sports construction business in Austin. Used daily by our 10-person team.';
      const result=inventory.querySelector('.result');
      if(result)result.innerHTML='<p><b>The challenge:</b> Manual material tracking and ordering made it difficult to know what was available, allocated to jobs or already on order.</p><p><b>The implementation:</b> I translated real warehouse and field workflows into a connected system for stock availability, job-level allocation, material consumption, reorder needs and purchase-order generation.</p><p><b>The outcome:</b> Our 10-person team uses the system daily. We have seen fewer wrong or missing materials on jobs and less time spent ordering. These improvements are qualitative; formal savings have not been measured.</p>';
      const chips=inventory.querySelector('.chips');
      if(chips)chips.innerHTML='<span class="chip">Real business adoption</span><span class="chip">Workflow discovery</span><span class="chip">AI-assisted development</span><span class="chip">Inventory & purchasing</span>';
    }

    const currentStatuses=[
      [inventory,'Used daily','Inventory & Ordering is currently used daily by Adam and his team.'],
      [court,'Used occasionally','Court Planner is currently used occasionally by Adam and his team.'],
      [build,'Ship-ready','Build Mode is ready to ship.'],
      [watt,'Almost ship-ready','Wattkins is almost ready to ship, with TestFlight iteration underway.'],
      [byTitle('HyFit'),'Almost ship-ready','HyFit is almost ready to ship, with working TestFlight builds.']
    ];
    currentStatuses.forEach(([card,label,detail])=>{
      if(!card)return;
      const chips=card.querySelector('.chips');
      if(chips){const badge=document.createElement('span');badge.className='chip';badge.textContent=label;chips.prepend(badge);}
      const result=card.querySelector('.result');
      if(result){const status=document.createElement('p');status.textContent=detail;status.style.margin='0 0 12px';result.prepend(status);}
    });
    const parent=inventory?.parentElement;
    if(parent&&stock&&inventory&&watt&&build&&court){
      const marker=document.createComment('selected-work');
      parent.insertBefore(marker,cases[0]);
      const ordered=[inventory,court,stock,watt,build,...cases.filter(el=>![stock,inventory,watt,court,build].includes(el))];
      ordered.forEach((el,i)=>{
        parent.insertBefore(el,marker);
        const label=el.querySelector('.case-copy .index');
        if(label)label.textContent=String(i+1).padStart(2,'0')+' · '+label.textContent.split('·').slice(1).join('·').trim();
      });
      marker.remove();
    }
    document.querySelectorAll('a,button,h1,h2,h3').forEach(el=>{
      if(el.textContent.trim()==='D10')el.textContent='Wattkins';
    });
    if(inventory && !document.querySelector('.implementation-intro')){
      const intro=document.createElement('div');
      intro.className='implementation-intro';
      intro.style.cssText='margin:0 0 30px;max-width:760px;line-height:1.6';
      intro.innerHTML='<div class="index">PRACTICAL AI · REAL BUSINESS OPERATIONS</div><h2 style="margin:12px 0">I turn everyday business problems into working tools.</h2><p>With 10+ years in operations and construction, I bring firsthand experience in scheduling, materials, customer communication and project delivery to AI implementation. I focus on understanding the workflow, building a practical solution and getting people to use it.</p><p><b>For small businesses:</b> inventory and purchasing, scheduling, customer communications and internal knowledge workflows. Start with a real operational problem, not a technology demo.</p>';
      inventory.parentElement.insertBefore(intro,inventory);
    }
    const meta=document.querySelector('meta[name="description"]');
    if(meta)meta.content='Adam Isabell — Austin operations and AI implementation specialist. Practical AI-assisted business tools, workflow automation and real team adoption.';
    document.title='Adam Isabell | Operations + AI Implementation';
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',updatePortfolio);
  else updatePortfolio();
})();
import { useMemo, useState } from 'react'
import { geoAlbersUsa, geoNaturalEarth1, geoPath } from 'd3-geo'
import { feature } from 'topojson-client'
import countries from 'world-atlas/countries-110m.json'
import states from 'us-atlas/states-10m.json'
import { fmt, sorted } from './report'
import { Card, Empty } from './Charts'

const names={'United States of America':'United States','United Kingdom':'United Kingdom','Dominican Rep.':'Dominican Republic','South Korea':'South Korea','Czechia':'Czech Republic'}
export default function RegionMap({groups}){
  const [usa,setUsa]=useState(true)
  const [selected,select]=useState(null)
  const shapes=useMemo(()=>{
    const src=usa?states:countries
    const collection=feature(src,usa?src.objects.states:src.objects.countries)
    if(!usa) collection.features=collection.features.filter(item=>item.properties.name!=='Antarctica')
    const projection=usa?geoAlbersUsa():geoNaturalEarth1()
    const path=geoPath(projection.fitExtent([[4,4],[716,363]],collection))
    return collection.features.map(item=>({key:item.properties.name,name:names[item.properties.name]||item.properties.name,d:path(item)}))
  },[usa])
  const values=groups[usa?'states':'countries']||{}
  const items=sorted(values)
  const max=Math.max(...items.map(([,v])=>v),1)
  const current=selected||items[0]?.[0]
  return <Card title="Page views by region" className="wa-wide" sub="Approximate network location. Small groups are combined."
    action={<div className="wa-segment">{['United States','World'].map((name,i)=>
      <button key={name} aria-pressed={usa===!i} onClick={()=>{setUsa(!i);select(null)}}>{name}</button>)}</div>}>
    {!items.length?<Empty/>:<div className="wa-map-layout">
      <div>
        <svg viewBox="0 0 720 370" className="wa-map" aria-label="Geographic distribution of views">
          {shapes.map(({name,key,d})=>{
            const v=values[name]
            return <path key={key} d={d} fill={name===current?'#ee5d3f':v?'hsl(213 65% '+(90-49*Math.sqrt(v/max))+'%)':'#e7ecf3'}
              onPointerEnter={()=>select(name)} onClick={()=>select(name)}>
              <title>{name+' · '+(v?fmt(v)+' views':'No separate total')}</title>
            </path>
          })}
        </svg>
        <p aria-live="polite"><b>{current}</b> · {values[current]?fmt(values[current])+' views':'No separate total'}</p>
      </div>
      <div className="wa-map-list">{items.map(([name,v])=>
        <button key={name} aria-pressed={name===current} onClick={()=>select(name)}>{name}<b>{fmt(v)}</b></button>)}</div>
    </div>}
  </Card>
}

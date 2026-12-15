import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

async function currentAgency(){
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return {supabase,agencyId:null};
  const {data}=await supabase.from("agency_memberships").select("agency_id").eq("user_id",user.id).eq("status","active").limit(1).maybeSingle();
  return {supabase,agencyId:data?.agency_id??null};
}

export async function GET(){
  const {supabase,agencyId}=await currentAgency();
  if(!agencyId) return NextResponse.json({state:null},{status:401});
  const {data,error}=await supabase.from("bookings")
    .select("id,starts_at,ends_at,workers_required,charge_rate,status,clients(company_name),venues(name),job_roles(name),shift_positions(status)")
    .eq("agency_id",agencyId).order("starts_at",{ascending:true});
  if(error) return NextResponse.json({error:error.message},{status:400});
  const bookings=(data??[]).map((row:any)=>{
    const start=new Date(row.starts_at),end=new Date(row.ends_at);
    const filled=(row.shift_positions??[]).filter((p:any)=>["assigned","completed"].includes(p.status)).length;
    return {id:row.id,client:row.clients?.company_name??"Client",venue:row.venues?.name??"Venue",role:row.job_roles?.name??"Role",
      date:start.toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"}),
      time:`${start.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})}–${end.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})}`,
      needed:row.workers_required,filled,status:String(row.status).split("_").map((v:string)=>v[0].toUpperCase()+v.slice(1)).join(" "),rate:Number(row.charge_rate)};
  });
  return NextResponse.json({state:{bookings}});
}

export async function POST(request:Request){
  const {supabase,agencyId}=await currentAgency();
  if(!agencyId) return NextResponse.json({error:"Sign in required"},{status:401});
  const body:any=await request.json();
  const booking=Array.isArray(body?.bookings)?body.bookings[0]:null;
  if(!booking) return NextResponse.json({error:"Booking details are required"},{status:400});
  const startsAt=new Date(booking.startsAt),endsAt=new Date(booking.endsAt);
  if(!Number.isFinite(startsAt.getTime())||!Number.isFinite(endsAt.getTime())||endsAt<=startsAt||startsAt<=new Date()) return NextResponse.json({error:"Choose a valid future shift with an end time after its start time"},{status:400});
  const [{data:client},{data:role}]=await Promise.all([
    supabase.from("clients").select("id").eq("agency_id",agencyId).eq("company_name",booking.client).maybeSingle(),
    supabase.from("job_roles").select("id").eq("agency_id",agencyId).eq("name",booking.role).maybeSingle()
  ]);
  if(!client||!role) return NextResponse.json({error:"Client or role was not found"},{status:400});
  let {data:venue}=await supabase.from("venues").select("id").eq("agency_id",agencyId).eq("client_id",client.id).eq("name",booking.venue).maybeSingle();
  if(!venue){const fallback=await supabase.from("venues").select("id").eq("agency_id",agencyId).eq("client_id",client.id).order("id").limit(1).maybeSingle();venue=fallback.data}
  if(!venue) return NextResponse.json({error:"Venue was not found"},{status:400});
  const {data,error}=await supabase.from("bookings").insert({agency_id:agencyId,client_id:client.id,venue_id:venue.id,job_role_id:role.id,status:"unfilled",
    starts_at:startsAt.toISOString(),ends_at:endsAt.toISOString(),workers_required:booking.needed,pay_rate:Number(booking.payRate||12.5),charge_rate:Number(booking.rate),
    uniform_requirements:booking.instructions||null,description:"Created in the ShiftPilot booking workspace"}).select("id").single();
  if(error) return NextResponse.json({error:error.message},{status:400});
  return NextResponse.json({ok:true,id:data.id});
}

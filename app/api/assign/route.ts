import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request:Request){
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return NextResponse.json({error:"Sign in required"},{status:401});

  const body:any=await request.json().catch(()=>({}));
  const {data:membership}=await supabase.from("agency_memberships")
    .select("agency_id,role").eq("user_id",user.id).eq("status","active").limit(1).maybeSingle();
  if(!membership||!["owner","admin","scheduler"].includes(membership.role))
    return NextResponse.json({error:"Scheduler access required"},{status:403});

  let bookingId=Number(body.bookingId||0);
  if(!bookingId){
    const {data:booking}=await supabase.from("bookings").select("id")
      .eq("agency_id",membership.agency_id).in("status",["unfilled","partially_filled"])
      .order("starts_at",{ascending:true}).limit(1).maybeSingle();
    bookingId=Number(booking?.id||0);
  }
  const {data:worker}=await supabase.from("workers").select("id,display_name")
    .eq("agency_id",membership.agency_id).eq("status","active")
    .order("reliability_score",{ascending:false}).limit(1).maybeSingle();
  if(!bookingId||!worker) return NextResponse.json({error:"An open booking and active worker are required"},{status:400});

  const {data:positionId,error}=await supabase.rpc("assign_worker_to_booking",{p_booking_id:bookingId,p_worker_id:worker.id});
  if(error) return NextResponse.json({error:error.message},{status:400});
  return NextResponse.json({ok:true,positionId,workerName:worker.display_name});
}

import { useState } from "react";
import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  InlineGrid,
  Card,
  BlockStack,
  InlineStack,
  Text,
  Box,
  Icon,
  Page,
} from "@shopify/polaris";

import {
  SettingsIcon,
  ReceiptDollarIcon,
  ChartHistogramFullIcon,
  ProductIcon,
  AirplaneIcon,
  CollectionIcon,
  DiscountIcon,
  LockIcon,
  ArrowDiagonalIcon,
  ShieldCheckMarkIcon,
  ClockIcon,
  ChevronRightIcon
} from "@shopify/polaris-icons";

import { useLoaderData, useNavigate } from "@remix-run/react";
import { arrayTooltipSearcher } from "recharts/types/state/optionsSlice";

import { authenticate } from "../shopify.server";
import { getShopPlanFromDB } from "../utils/planUtils";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const plan = await getShopPlanFromDB(session.shop);
  // Advanced is the highest plan, so there is nothing to upgrade to.
  return json({ canUpgrade: plan.key !== "advanced" });
};

export default function Settings() {
  const { canUpgrade } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const [hovered, setHovered] = useState<number | null>(null);
  const settingsCards = [
    {
      title: "General settings",
      description: "Branding, app embed and core preferences",
      icon: SettingsIcon,
      path: "/app/settings/general",
      color: "#0a07aa",
      bgColor:"#e7e7f3",
      active: true,
    },

    {
      title: "Classic bundle colors",
      // description: "Colors used for Classic bundle",
      // path: "/app/settings/classic?widget=volume-widget",
      icon: ProductIcon,
      color: "#2d2ace",
      bgColor:"#eef0fc",
      active: false,
    },

    {
      title: "Mix & Match bundle colors",
      description: "",
      icon: AirplaneIcon,
      color: "#14a706",
      bgColor:"#e1f1e0",
      active: false,
    },

    {
      title: "Sectioned mix & match bundle colors",
      description: "",
      icon: CollectionIcon,
      color: "#1c66c7",
      bgColor:"#d6e5fa",
      active: false,
    },

    {
      title: "Volume discount colors",
      description: "Colors used for volume discounts",
      icon: ReceiptDollarIcon,
      path: "/app/settings/vol?widget=volume-widget",
      color: "#ce7808",
      bgColor:"#fceeda",
      active: true,
    },

    {
      title: "Discount popup colors",
      description: "",
      icon: DiscountIcon,
      color: "#be17b0",
      bgColor:"#f8e0f6",
      active: false,
    },

    {
      title: "Quantity break colors",
      description: "Colors used for quantity breaks",
      icon: ChartHistogramFullIcon,
      path: "/app/settings/qty?widget=bundler-widget",
      color: "#1883b9",
      bgColor:"#d7ebf5",
      active: true,
    },
  ];

 

return (
<Page title="Settings" subtitle="Manage your bundle kit configuration">

<style>{`
.Polaris-Page {
    max-width: 1200px !important;
}
    .settings-wrapper {
    padding-bottom: 50px;
}
    button.upgrade-button {
    display: flex;
    align-items: center;
}
body {
    background: radial-gradient(circle at top left, rgba(120, 90, 255, .18), transparent 25%), radial-gradient(circle at bottom right, rgba(120, 90, 255, .15), transparent 25%), #fafbff !important;
    background-repeat: no-repeat  !important;
}
/* ===============================
   HEADER ICON + TITLE
================================ */

.settings-header{
 display:flex;
 align-items:center;
 gap:18px;
 margin-bottom:28px;
}

.settings-header-icon{
 width:70px;
 height:70px;
 border-radius:20px;
 background:
 linear-gradient(
 145deg,
 #ffffff,
 #eee8ff
 );
 display:flex;
 align-items:center;
 justify-content:center;
 color:#6235f5;
 box-shadow:
 0 10px 30px rgba(90,50,200,.12);
}
.settings-title{
 font-size:34px;
 font-weight:800;
 color:#111126;
 margin:0;
}
.settings-subtitle{
 margin-top:5px;
 color:#66658a;
 font-size:15px;
}
/* ===============================
   UPGRADE BANNER
================================ */


.upgrade-banner{
 margin-top:25px;
 background:
 linear-gradient(
 110deg,
 #6234f5,
 #8a4df7,
 #bd6cf5
 );
 border-radius:20px;
 padding:30px;
 display:flex;
 align-items:center;
 justify-content:space-between;
 gap:20px;
 position:relative;
 overflow:hidden;
 box-shadow:
 0 18px 40px rgba(90,45,240,.25);

}
.upgrade-banner:after{
content:"";
position:absolute;
width:500px;
height:160px;
right:100px;
bottom:-80px;
border-top:
1px solid rgba(255,255,255,.4);
border-radius:50%;
}

.upgrade-left{
display:flex;
align-items:center;
gap:18px;
z-index:2;
}

.upgrade-icon{

width:65px;

height:65px;

border-radius:18px;

background:
rgba(255,255,255,.18);

display:flex;

align-items:center;

justify-content:center;

color:white;

}



.upgrade-title{

margin:0;

font-size:21px;

font-weight:750;

color:white;

}



.upgrade-desc{

margin-top:7px;

font-size:14px;

color:#eee8ff;

}



.upgrade-button{

background:white;

border:none;

color:#5829ea;

font-weight:750;

font-size:15px;

padding:14px 28px;

border-radius:14px;

cursor:pointer;

z-index:2;

}



/* ===============================
   SETTINGS GRID
================================ */


.settings-grid{

margin-top:28px;

display:grid;

grid-template-columns:
repeat(3,1fr);

gap:22px;

}



.setting-card{

height:135px;

background:white;

border-radius:20px;

border:
1px solid #e7e2fb;

padding:22px;

display:flex;

align-items:center;

gap:18px;

cursor:pointer;

transition:.25s;


box-shadow:
0 12px 35px rgba(60,45,120,.07);

}



.setting-card:hover{

transform:
translateY(-6px);


box-shadow:
0 18px 45px rgba(60,45,120,.14);

}



.setting-icon{

width:55px;

height:55px;

border-radius:16px;

display:flex;

align-items:center;

justify-content:center;

flex-shrink:0;

}



.setting-content{

flex:1;

}



.setting-name{

font-size:16px;

font-weight:750;

color:#111126;

}



.setting-desc{

margin-top:6px;

font-size:14px;

color:#69678c;

line-height:1.4;

}



.coming{

display:inline-block;

margin-top:7px;

padding:5px 13px;

background:#f0edff;

color:#6034f5;

border-radius:20px;

font-size:12px;

font-weight:700;

}



.arrow{

font-size:22px;

color:#111;

}



/* ===============================
   SAFE BOX
================================ */


.safe-box{

margin-top:30px;

padding:24px;

border-radius:20px;

background:
rgba(255,255,255,.85);

border:
1px solid #ddd8fa;

display:flex;

align-items:center;

justify-content:space-between;

gap:20px;

}



.safe-left{

display:flex;

align-items:center;

gap:18px;

}



.safe-icon{

width:55px;

height:55px;

border-radius:16px;

background:#eee8ff;

display:flex;

align-items:center;

justify-content:center;

color:#6034f5;

}



.safe-title{

font-size:17px;

font-weight:750;

}



.safe-text{

font-size:14px;

color:#69678c;

margin-top:5px;

}



.activity-btn{

padding:13px 24px;

border-radius:14px;

border:
1px solid #d8d1f6;

background:white;

color:#5428e8;

font-weight:700;

display:flex;

gap:8px;

align-items:center;

}



/* ===============================
 RESPONSIVE
================================ */


@media(max-width:900px){

.settings-grid{

grid-template-columns:
repeat(2,1fr);

}


.upgrade-banner{

flex-direction:column;

align-items:flex-start;

}


.upgrade-button{

width:100%;

}



.safe-box{

flex-direction:column;

align-items:flex-start;

}



.activity-btn{
        max-width: max-content !important;
width:100%;

justify-content:center;

}

}



@media(max-width:600px){

.Polaris-Page {
    padding: 0 !important;
}
.settings-title{

font-size:28px;

}


.settings-grid{

grid-template-columns:
1fr;

}


.setting-card{

height:auto;

min-height:120px;

}



.upgrade-banner{

padding:22px;

}


.upgrade-title{

font-size:18px;

}


.safe-box{

padding:18px;

}


}

`}</style>



<div className="settings-wrapper">


{/* HEADER */}

<div className="settings-header">

<div className="settings-header-icon">
<Icon source={SettingsIcon}/>
</div>


<div>

<h1 className="settings-title">
Settings
</h1>

<p className="settings-subtitle">
Manage your bundle kit configuration
</p>

</div>

</div>



{/* UPGRADE */}

{canUpgrade && (
<div className="upgrade-banner">


<div className="upgrade-left">


<div className="upgrade-icon">

<Icon source={LockIcon}/>

</div>


<div>

<p className="upgrade-title">
Unlock the full potential
</p>


<p className="upgrade-desc">
Get access to advanced customization, priority support,
<br/>
and powerful bundle features.
</p>


</div>


</div>



<button

className="upgrade-button"

onClick={()=>navigate("/app/billing")}

>

Upgrade Now
<Icon source={ArrowDiagonalIcon}/>

</button>


</div>
)}




{/* CARDS */}

<div className="settings-grid">


{
settingsCards.map((item,index)=>(


<div

key={index}

className="setting-card"

onClick={()=>{

item.active
?
navigate(item.path)
:
alert("Coming soon...")

}}

>


<div

className="setting-icon"

style={{

background:item.bgColor,

color:item.color

}}

>

<Icon source={item.icon}/>

</div>



<div className="setting-content">


<div className="setting-name">

{item.title}

</div>



{

item.description?.trim()

?

<div className="setting-desc">

{item.description}

</div>


:

<div className="coming">

Coming soon...

</div>

}


</div>



<div className="arrow">

›

</div>



</div>


))

}


</div>




{/* SAFE */}

<div className="safe-box">


<div className="safe-left">


<div className="safe-icon">

<Icon source={ShieldCheckMarkIcon}/>

</div>



<div>

<div className="safe-title">

Your settings. Always safe.

</div>


<div className="safe-text">

Your configuration is securely saved and backed up in real-time.

</div>


</div>


</div>



<button

className="activity-btn"

onClick={()=>navigate("/app/billing")}

>

<Icon source={ClockIcon}/>

View Activity Log

</button>



</div>



</div>


</Page>
);
}

using System;
using System.IO;
using System.Windows.Forms;
public class WindowTargetFixture {
 static string file;
 static Button Button(Form form,string name,int x,int y,Action action){var b=new Button {Name=name,Text=name,AccessibleName=name,Left=x,Top=y,Width=150,Height=32};b.Click+=(s,e)=>action();form.Controls.Add(b);return b;}
 static Form Editor(string size,int width,int height){
  var f=new Form {Text="PC Window acceptance "+size,Width=width,Height=height,StartPosition=FormStartPosition.CenterScreen};
  var input=new TextBox {AccessibleName="Fixture title",Name="fixtureTitle",Left=20,Top=20,Width=240};f.Controls.Add(input);
  Button(f,"Record fixture",20,65,()=>File.WriteAllText(file,size+":"+input.Text));
  Button(f,"Duplicate",20,110,()=>File.WriteAllText(file,size+":A")).Name="duplicateA";
  Button(f,"Duplicate",180,110,()=>File.WriteAllText(file,size+":B")).Name="duplicateB";
  Button(f,"Maximize fixture",20,155,()=>f.WindowState=FormWindowState.Maximized);
  return f;
 }
 [STAThread] public static void Main(string[] args){file=args[0];Application.EnableVisualStyles();var root=new Form {Text="PC Window acceptance main",Width=500,Height=250};
  Button(root,"Open small fixture",20,20,()=>Editor("small",370,260).Show(root));
  Button(root,"Open large fixture",20,65,()=>Editor("large",1180,780).Show(root));
  Button(root,"Open modal fixture",20,110,()=>{using(var modal=new Form {Text="PC Window acceptance modal",Width=330,Height=170,StartPosition=FormStartPosition.CenterParent}){Button(modal,"Cancel fixture",20,30,()=>{File.WriteAllText(file,"modal:cancelled");modal.Close();});modal.ShowDialog(root);}});
  Application.Run(root);
 }
}
